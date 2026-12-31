import { BOXES, boxIndex, COLUMNS, GRID_SIZE, ROWS } from "../core/board";
import { validatePuzzlePool } from "../core/puzzle-validation";
import { downloadPuzzlePool } from "../storage/puzzle-export";
import {
  type ClearRecord,
  type SavedGame,
  SudokuStorage,
} from "../storage/sudoku-storage";
import type { Difficulty, Puzzle, PuzzlePool } from "../core/types";
import {
  type GeneratePoolOptions,
  type GenerationTask,
  GeneratorClient,
} from "../worker/generator-client";

interface UndoSnapshot {
  values: number[];
  noteMasks: number[];
}

interface GameState {
  puzzle: Puzzle;
  values: number[];
  noteMasks: number[];
  mistakes: number;
  elapsedSeconds: number;
  autoRemoveNotes: boolean;
  noteMode: boolean;
  selectedCell: number | null;
  completed: boolean;
}

const DIFFICULTY_NAMES: Record<Difficulty, string> = {
  beginner: "初級",
  intermediate: "中級",
  advanced: "上級",
};

const DIFFICULTIES: Difficulty[] = ["beginner", "intermediate", "advanced"];
const MAX_UNDO_STEPS = 100;
const MISTAKE_DISPLAY_MS = 620;
const UNIT_EFFECT_MS = 700;

export class SudokuApp {
  private readonly storage: SudokuStorage;
  private readonly generator: GeneratorClient;
  private readonly pools = new Map<Difficulty, PuzzlePool>();
  private readonly usedPuzzleIds = new Set<string>();
  private readonly undoStack: UndoSnapshot[] = [];
  private readonly celebratedUnits = new Set<string>();
  private readonly unitTimers = new Map<
    number,
    ReturnType<typeof setTimeout>
  >();
  private readonly poolIssues: string[] = [];
  private game: GameState | null = null;
  private temporaryMistake: { cell: number; digit: number } | null = null;
  private mistakeTimer?: ReturnType<typeof setTimeout>;
  private clockTimer?: ReturnType<typeof setInterval>;
  private generationTask: GenerationTask<PuzzlePool[]> | null = null;
  private generatedPools: PuzzlePool[] = [];
  private selectedDifficulty: Difficulty = "beginner";
  private busy = false;
  private reducedMotion = false;
  private readonly motionQuery: MediaQueryList;

  constructor(
    private readonly root: HTMLElement,
    storage = new SudokuStorage(),
    generator = new GeneratorClient(),
  ) {
    this.storage = storage;
    this.generator = generator;
    this.motionQuery = globalThis.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    this.reducedMotion = this.motionQuery.matches;
    this.root.classList.toggle("is-reduced-motion", this.reducedMotion);
    this.root.innerHTML = createAppMarkup();
    this.renderBoardMarkup();
    this.bindEvents();
    this.motionQuery.addEventListener("change", this.onMotionPreferenceChanged);
    this.render();
  }

  async initialize(): Promise<void> {
    await this.loadPuzzlePools();
    let startupNotice = "";

    try {
      const savedGame = this.storage.loadCurrentGame();
      if (savedGame) {
        this.game = gameFromSavedGame(savedGame);
        this.selectedDifficulty = savedGame.puzzle.difficulty;
        this.usedPuzzleIds.add(savedGame.puzzle.id);
      }
    } catch (error) {
      startupNotice = `保存データを読み込めませんでした: ${
        errorMessage(error)
      }`;
    }

    try {
      this.renderHistory(this.storage.loadClearHistory());
    } catch (error) {
      startupNotice = appendNotice(
        startupNotice,
        `クリア履歴を読み込めませんでした: ${errorMessage(error)}`,
      );
    }

    if (this.game) {
      this.startClock();
      this.render();
      const notices = [startupNotice, this.poolWarning()].filter(Boolean);
      this.setStatus(
        notices.join(" / ") || "保存した盤面を復元しました。",
        notices.length > 0 ? "error" : "neutral",
      );
      return;
    }

    await this.startNewGame("beginner");
    if (startupNotice && this.game) {
      this.setStatus(
        `${startupNotice} 新しい盤面でゲームを開始しました。 ${this.poolWarning()}`,
        "error",
      );
    }
  }

  dispose(): void {
    this.motionQuery.removeEventListener(
      "change",
      this.onMotionPreferenceChanged,
    );
    globalThis.clearInterval(this.clockTimer);
    globalThis.clearTimeout(this.mistakeTimer);
    for (const timer of this.unitTimers.values()) {
      globalThis.clearTimeout(timer);
    }
    this.generator.close();
  }

  private readonly onMotionPreferenceChanged = (
    event: MediaQueryListEvent,
  ): void => {
    this.reducedMotion = event.matches;
    this.root.classList.toggle("is-reduced-motion", this.reducedMotion);
  };

  private bindEvents(): void {
    this.root.addEventListener("click", (event) => {
      if (!(event.target instanceof Element)) return;
      const cellButton = event.target.closest<HTMLButtonElement>("[data-cell]");
      if (cellButton) {
        this.selectCell(Number(cellButton.dataset.cell));
        return;
      }

      const numberButton = event.target.closest<HTMLButtonElement>(
        "[data-number]",
      );
      if (numberButton) {
        this.enterDigit(Number(numberButton.dataset.number));
        return;
      }

      const poolButton = event.target.closest<HTMLButtonElement>(
        "[data-pool-index]",
      );
      if (poolButton) {
        this.downloadPool(Number(poolButton.dataset.poolIndex));
        return;
      }

      const actionButton = event.target.closest<HTMLButtonElement>(
        "[data-action]",
      );
      if (actionButton) this.handleAction(actionButton.dataset.action ?? "");
    });

    this.element<HTMLSelectElement>("#difficulty-select").addEventListener(
      "change",
      (event) => {
        const value = (event.currentTarget as HTMLSelectElement).value;
        if (isDifficulty(value)) this.selectedDifficulty = value;
      },
    );

    this.element<HTMLInputElement>("#auto-remove-notes").addEventListener(
      "change",
      (event) => {
        if (!this.game || this.game.completed || this.busy) return;
        this.game.autoRemoveNotes =
          (event.currentTarget as HTMLInputElement).checked;
        this.persistGame();
      },
    );
  }

  private async loadPuzzlePools(): Promise<void> {
    await Promise.all(DIFFICULTIES.map(async (difficulty) => {
      const url = new URL(
        `${import.meta.env.BASE_URL}puzzles/${difficulty}.json`,
        document.baseURI,
      );
      try {
        const response = await fetch(url);
        if (response.status === 404) {
          this.poolIssues.push(
            `${DIFFICULTY_NAMES[difficulty]}の問題プールがありません`,
          );
          return;
        }
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const pool = validatePuzzlePool(await response.json());
        if (pool.difficulty !== difficulty) {
          throw new Error("JSONの難易度とファイル名が一致しません");
        }
        this.pools.set(difficulty, pool);
      } catch (error) {
        this.poolIssues.push(
          `${DIFFICULTY_NAMES[difficulty]}の問題プールを読み込めません: ${
            errorMessage(error)
          }`,
        );
      }
    }));
  }

  private async startNewGame(difficulty: Difficulty): Promise<void> {
    if (this.busy) return;
    this.selectedDifficulty = difficulty;
    this.clearTemporaryEffects();
    this.busy = true;
    this.render();
    this.setStatus(
      this.poolIssues.length > 0
        ? "検証済みプールが不足しているため、Workerで問題を生成しています。"
        : `${DIFFICULTY_NAMES[difficulty]}の問題を準備しています。`,
    );

    try {
      const pooledPuzzle = this.takePooledPuzzle(difficulty);
      const poolWasAvailable = this.pools.has(difficulty);
      let puzzle: Puzzle;
      let usedFallback = false;
      let usedWorker = false;
      if (pooledPuzzle) {
        puzzle = pooledPuzzle;
      } else {
        try {
          puzzle = await this.generator.generatePuzzle(difficulty).result;
          usedWorker = true;
        } catch (error) {
          const fallback = this.pools.get(difficulty)?.puzzles[0];
          if (!fallback) throw error;
          puzzle = fallback;
          usedFallback = true;
        }
      }
      this.game = {
        puzzle,
        values: [...puzzle.givens],
        noteMasks: Array<number>(81).fill(0),
        mistakes: 0,
        elapsedSeconds: 0,
        autoRemoveNotes: true,
        noteMode: false,
        selectedCell: null,
        completed: false,
      };
      this.undoStack.length = 0;
      this.celebratedUnits.clear();
      this.root.classList.remove("is-victory");
      this.clearCurrentGameEffects();
      this.startClock();
      if (this.persistGame()) {
        const message = usedFallback
          ? "Worker生成に失敗したため、検証済みプールの問題を再利用します。"
          : usedWorker
          ? poolWasAvailable
            ? "検証済みプールを使い切ったため、Worker生成の問題を開始しました。"
            : "検証済みプールが利用できないため、Worker生成の問題を開始しました。"
          : `${DIFFICULTY_NAMES[difficulty]}の問題を開始しました。`;
        this.setStatus(
          appendNotice(message, this.poolWarning()),
          this.poolIssues.length > 0 ? "error" : "neutral",
        );
      }
    } catch (error) {
      this.setStatus(
        `問題を準備できませんでした: ${errorMessage(error)}`,
        "error",
      );
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private takePooledPuzzle(difficulty: Difficulty): Puzzle | null {
    const pool = this.pools.get(difficulty);
    if (!pool || pool.puzzles.length === 0) return null;
    const candidates = pool.puzzles.filter((puzzle) =>
      !this.usedPuzzleIds.has(puzzle.id)
    );
    if (candidates.length === 0) return null;
    const puzzle = candidates[Math.floor(Math.random() * candidates.length)];
    this.usedPuzzleIds.add(puzzle.id);
    return puzzle;
  }

  private selectCell(cell: number): void {
    if (!this.game || this.busy || this.game.completed) return;
    if (!Number.isInteger(cell) || cell < 0 || cell >= 81) return;
    this.game.selectedCell = cell;
    this.render();
  }

  private enterDigit(digit: number): void {
    const game = this.game;
    const cell = game?.selectedCell;
    if (
      !game ||
      cell === null ||
      cell === undefined ||
      this.busy ||
      game.completed ||
      this.temporaryMistake ||
      game.puzzle.givens[cell] !== 0 ||
      game.values[cell] !== 0 ||
      !isDigit(digit) ||
      this.countDigit(digit) >= 9
    ) return;

    if (game.noteMode) {
      this.pushUndo();
      game.noteMasks[cell] ^= 1 << (digit - 1);
      this.persistGame();
      this.render();
      return;
    }

    if (game.puzzle.solution[cell] !== digit) {
      this.temporaryMistake = { cell, digit };
      this.render();
      this.setStatus(
        "入力が違います。確認後に消去してミス数へ加算します。",
        "error",
      );
      this.mistakeTimer = globalThis.setTimeout(() => {
        this.temporaryMistake = null;
        if (this.game) this.game.mistakes += 1;
        const saved = this.persistGame();
        this.render();
        if (saved) {
          this.setStatus("ミスを記録しました。続けて入力できます。", "error");
        }
      }, MISTAKE_DISPLAY_MS);
      return;
    }

    this.pushUndo();
    game.values[cell] = digit;
    game.noteMasks[cell] = 0;
    if (game.autoRemoveNotes) this.removePeerNotes(cell, digit);
    this.celebrateCompletedUnits();
    this.render();
    if (this.persistGame()) this.setStatus("数字を確定しました。");
    if (
      game.values.every((value, index) => value === game.puzzle.solution[index])
    ) {
      this.finishGame();
    }
  }

  private removePeerNotes(cell: number, digit: number): void {
    const game = this.game;
    if (!game) return;
    const peers = new Set([
      ...ROWS[Math.floor(cell / GRID_SIZE)],
      ...COLUMNS[cell % GRID_SIZE],
      ...BOXES[boxIndex(cell)],
    ]);
    const bit = 1 << (digit - 1);
    for (const peer of peers) {
      if (game.puzzle.givens[peer] === 0) game.noteMasks[peer] &= ~bit;
    }
  }

  private clearSelectedCell(): void {
    const game = this.game;
    const cell = game?.selectedCell;
    if (
      !game ||
      cell === null ||
      cell === undefined ||
      game.completed ||
      this.busy ||
      game.puzzle.givens[cell] !== 0 ||
      (game.values[cell] === 0 && game.noteMasks[cell] === 0)
    ) return;
    this.pushUndo();
    game.values[cell] = 0;
    game.noteMasks[cell] = 0;
    this.invalidateIncompleteUnits();
    this.render();
    if (this.persistGame()) this.setStatus("選択したマスを消去しました。");
  }

  private undo(): void {
    const game = this.game;
    const previous = this.undoStack.pop();
    if (!game || !previous || game.completed || this.busy) return;
    game.values = previous.values;
    game.noteMasks = previous.noteMasks;
    this.invalidateIncompleteUnits();
    this.render();
    if (this.persistGame()) this.setStatus("直前の入力を取り消しました。");
  }

  private resetGame(): void {
    const game = this.game;
    if (!game || game.completed || this.busy) return;
    this.clearTemporaryEffects();
    game.values = [...game.puzzle.givens];
    game.noteMasks = Array<number>(81).fill(0);
    game.mistakes = 0;
    game.elapsedSeconds = 0;
    game.noteMode = false;
    game.selectedCell = null;
    this.undoStack.length = 0;
    this.celebratedUnits.clear();
    this.root.classList.remove("is-victory");
    this.clearCurrentGameEffects();
    this.render();
    if (this.persistGame()) this.setStatus("盤面を初期状態に戻しました。");
  }

  private finishGame(): void {
    const game = this.game;
    if (!game || game.completed) return;
    game.completed = true;
    this.root.classList.add("is-victory");
    this.setStatus(
      `クリアしました。ミス ${game.mistakes} 回、時間 ${
        formatTime(game.elapsedSeconds)
      }。`,
      "success",
    );
    try {
      this.storage.saveClearRecord({
        puzzleId: game.puzzle.id,
        difficulty: game.puzzle.difficulty,
        completedAt: new Date().toISOString(),
        mistakes: game.mistakes,
        elapsedSeconds: game.elapsedSeconds,
      });
      this.storage.saveCurrentGame(null);
      this.renderHistory(this.storage.loadClearHistory());
    } catch (error) {
      this.setStatus(
        `クリアしましたが、履歴を保存できませんでした: ${errorMessage(error)}`,
        "error",
      );
    }
    this.render();
  }

  private celebrateCompletedUnits(): void {
    const game = this.game;
    if (!game) return;
    const units = [
      ...ROWS.map((cells, index) => ({ type: "row", index, cells })),
      ...COLUMNS.map((cells, index) => ({ type: "column", index, cells })),
      ...BOXES.map((cells, index) => ({ type: "box", index, cells })),
    ];
    for (const unit of units) {
      const key = `${unit.type}-${unit.index}`;
      const complete = unit.cells.every((cell) =>
        game.values[cell] === game.puzzle.solution[cell]
      );
      if (!complete) {
        this.celebratedUnits.delete(key);
        continue;
      }
      if (this.celebratedUnits.has(key)) continue;
      this.celebratedUnits.add(key);
      for (const cell of unit.cells) {
        const element = this.cellElement(cell);
        element.classList.add("is-completing");
        const priorTimer = this.unitTimers.get(cell);
        if (priorTimer) globalThis.clearTimeout(priorTimer);
        this.unitTimers.set(
          cell,
          globalThis.setTimeout(() => {
            element.classList.remove("is-completing");
            this.unitTimers.delete(cell);
          }, UNIT_EFFECT_MS),
        );
      }
    }
  }

  private invalidateIncompleteUnits(): void {
    const game = this.game;
    if (!game) return;
    const units = [
      ...ROWS.map((cells, index) => ({ type: "row", index, cells })),
      ...COLUMNS.map((cells, index) => ({ type: "column", index, cells })),
      ...BOXES.map((cells, index) => ({ type: "box", index, cells })),
    ];
    for (const unit of units) {
      if (
        !unit.cells.every((cell) =>
          game.values[cell] === game.puzzle.solution[cell]
        )
      ) {
        this.celebratedUnits.delete(`${unit.type}-${unit.index}`);
      }
    }
  }

  private pushUndo(): void {
    const game = this.game;
    if (!game) return;
    this.undoStack.push({
      values: [...game.values],
      noteMasks: [...game.noteMasks],
    });
    if (this.undoStack.length > MAX_UNDO_STEPS) this.undoStack.shift();
  }

  private countDigit(digit: number): number {
    return this.game?.values.filter((value) => value === digit).length ?? 0;
  }

  private persistGame(): boolean {
    const game = this.game;
    if (!game || game.completed) return true;
    const saved: SavedGame = {
      schemaVersion: 1,
      puzzle: game.puzzle,
      values: game.values,
      noteMasks: game.noteMasks,
      mistakes: game.mistakes,
      elapsedSeconds: game.elapsedSeconds,
      autoRemoveNotes: game.autoRemoveNotes,
      noteMode: game.noteMode,
      savedAt: new Date().toISOString(),
    };
    try {
      this.storage.saveCurrentGame(saved);
      return true;
    } catch (error) {
      this.setStatus(
        `盤面を保存できませんでした: ${errorMessage(error)}`,
        "error",
      );
      return false;
    }
  }

  private startClock(): void {
    globalThis.clearInterval(this.clockTimer);
    this.clockTimer = globalThis.setInterval(() => {
      if (!this.game || this.game.completed) return;
      this.game.elapsedSeconds += 1;
      this.element<HTMLElement>("#elapsed-time").textContent = formatTime(
        this.game.elapsedSeconds,
      );
      if (this.game.elapsedSeconds % 5 === 0) this.persistGame();
    }, 1000);
  }

  private async handleAction(action: string): Promise<void> {
    switch (action) {
      case "new-game":
        await this.startNewGame(this.selectedDifficulty);
        break;
      case "note-mode":
        if (!this.game || this.game.completed || this.busy) return;
        this.game.noteMode = !this.game.noteMode;
        this.persistGame();
        this.render();
        break;
      case "clear":
        this.clearSelectedCell();
        break;
      case "undo":
        this.undo();
        break;
      case "reset":
        this.resetGame();
        break;
      case "generate-pool":
        await this.generatePools();
        break;
      case "cancel-pool":
        this.generationTask?.cancel();
        break;
    }
  }

  private async generatePools(): Promise<void> {
    if (this.generationTask) return;
    const difficultyValue = this.element<HTMLSelectElement>("#pool-difficulty")
      .value;
    const countValue = Number(
      this.element<HTMLInputElement>("#pool-count").value,
    );
    if (
      !(difficultyValue === "all" || isDifficulty(difficultyValue)) ||
      !Number.isInteger(countValue) ||
      countValue < 20 ||
      countValue > 30
    ) {
      this.setStatus(
        "問題数は20〜30題、難易度を正しく指定してください。",
        "error",
      );
      return;
    }

    const options: GeneratePoolOptions = {
      difficulty: difficultyValue,
      count: countValue,
      maxAttempts: 1000,
      onProgress: ({ completed, total, difficulty }) => {
        this.setStatus(
          `${DIFFICULTY_NAMES[difficulty]}を生成中: ${completed}/${total}題`,
        );
      },
    };
    const task = this.generator.generatePool(options);
    this.generationTask = task;
    this.generatedPools = [];
    this.renderDownloads();
    this.render();
    this.setStatus("検証済み問題プールを生成しています。");

    try {
      const pools = await task.result;
      this.generatedPools = pools;
      this.renderDownloads();
      this.setStatus(
        `${
          pools.reduce((total, pool) => total + pool.puzzles.length, 0)
        }題を生成しました。難易度別JSONをダウンロードできます。`,
        "success",
      );
    } catch (error) {
      this.setStatus(
        `問題プールを生成できませんでした: ${errorMessage(error)}`,
        "error",
      );
    } finally {
      this.generationTask = null;
      this.render();
    }
  }

  private downloadPool(index: number): void {
    const pool = this.generatedPools[index];
    if (!pool) {
      this.setStatus("ダウンロード対象の問題プールがありません。", "error");
      return;
    }
    try {
      downloadPuzzlePool(pool);
      this.setStatus(
        `${DIFFICULTY_NAMES[pool.difficulty]}のJSONを作成しました。`,
      );
    } catch (error) {
      this.setStatus(
        `JSONを書き出せませんでした: ${errorMessage(error)}`,
        "error",
      );
    }
  }

  private render(): void {
    const game = this.game;
    this.root.classList.toggle("is-victory", Boolean(game?.completed));
    const difficultySelect = this.element<HTMLSelectElement>(
      "#difficulty-select",
    );
    difficultySelect.value = this.selectedDifficulty;
    difficultySelect.disabled = this.busy;

    const meta = this.element<HTMLElement>("#game-meta");
    meta.hidden = !game;
    this.element<HTMLElement>("#elapsed-time").textContent = formatTime(
      game?.elapsedSeconds ?? 0,
    );
    this.element<HTMLElement>("#mistake-count").textContent = String(
      game?.mistakes ?? 0,
    );
    this.element<HTMLElement>("#difficulty-label").textContent = game
      ? DIFFICULTY_NAMES[game.puzzle.difficulty]
      : "-";

    const selectedValue = game?.selectedCell === null || !game
      ? 0
      : game.values[game.selectedCell];
    for (let cell = 0; cell < 81; cell += 1) {
      const button = this.cellElement(cell);
      const value = this.temporaryMistake?.cell === cell
        ? this.temporaryMistake.digit
        : game?.values[cell] ?? 0;
      const given = Boolean(game && game.puzzle.givens[cell] !== 0);
      const selected = game?.selectedCell === cell;
      const row = Math.floor(cell / GRID_SIZE);
      const column = cell % GRID_SIZE;
      const related = game?.selectedCell !== null &&
        game?.selectedCell !== undefined &&
        (Math.floor(game.selectedCell / GRID_SIZE) === row ||
          game.selectedCell % GRID_SIZE === column ||
          boxIndex(game.selectedCell) === boxIndex(cell));
      button.classList.toggle("is-given", Boolean(given));
      button.classList.toggle("is-selected", Boolean(selected));
      button.classList.toggle("is-peer", Boolean(related && !selected));
      button.classList.toggle(
        "is-same-number",
        Boolean(value !== 0 && selectedValue === value && !selected),
      );
      button.classList.toggle(
        "is-mistake",
        this.temporaryMistake?.cell === cell,
      );
      button.disabled = !game || this.busy || game.completed;
      button.setAttribute("aria-selected", String(Boolean(selected)));
      const labelValue = value !== 0 ? String(value) : "空欄";
      button.setAttribute(
        "aria-label",
        `${row + 1}行${column + 1}列、${labelValue}${
          given ? "、初期数字" : ""
        }`,
      );
      button.querySelector<HTMLElement>(".sudoku-cell-value")!.textContent =
        value === 0 ? "" : String(value);

      const noteMask = game?.noteMasks[cell] ?? 0;
      button.querySelectorAll<HTMLElement>(".sudoku-note").forEach(
        (note, index) => {
          note.textContent = noteMask & (1 << index) ? String(index + 1) : "";
        },
      );
    }

    for (let digit = 1; digit <= 9; digit += 1) {
      const button = this.element<HTMLButtonElement>(
        `[data-number="${digit}"]`,
      );
      const count = this.countDigit(digit);
      const complete = count >= 9;
      const unavailable = !game ||
        this.busy ||
        game.completed ||
        this.temporaryMistake !== null ||
        game.selectedCell === null ||
        game.puzzle.givens[game.selectedCell] !== 0 ||
        game.values[game.selectedCell] !== 0 ||
        complete;
      button.disabled = unavailable;
      button.classList.toggle("is-complete", complete);
      button.setAttribute(
        "aria-label",
        complete ? `${digit}、配置完了` : `${digit}、残り${9 - count}個`,
      );
      button.querySelector("small")!.textContent = complete
        ? "完了"
        : `残${9 - count}`;
    }

    const noteButton = this.element<HTMLButtonElement>(
      '[data-action="note-mode"]',
    );
    noteButton.disabled = !game || this.busy || Boolean(game?.completed);
    noteButton.classList.toggle("is-active", Boolean(game?.noteMode));
    noteButton.setAttribute("aria-pressed", String(Boolean(game?.noteMode)));
    noteButton.textContent = game?.noteMode ? "メモ入力: ON" : "メモ入力: OFF";

    this.element<HTMLInputElement>("#auto-remove-notes").checked =
      game?.autoRemoveNotes ?? true;
    this.element<HTMLInputElement>("#auto-remove-notes").disabled = !game ||
      this.busy || Boolean(game?.completed);
    this.element<HTMLButtonElement>('[data-action="clear"]').disabled = !game ||
      this.busy || Boolean(game?.completed) ||
      game.selectedCell === null ||
      (game.selectedCell !== null &&
        game.puzzle.givens[game.selectedCell] !== 0);
    this.element<HTMLButtonElement>('[data-action="undo"]').disabled = !game ||
      this.busy || Boolean(game?.completed) || this.undoStack.length === 0;
    this.element<HTMLButtonElement>('[data-action="reset"]').disabled = !game ||
      this.busy || Boolean(game?.completed);
    this.element<HTMLButtonElement>('[data-action="new-game"]').disabled =
      this.busy;
    this.element<HTMLButtonElement>('[data-action="cancel-pool"]').hidden =
      !this.generationTask;
    this.element<HTMLButtonElement>('[data-action="generate-pool"]').disabled =
      Boolean(this.generationTask);
  }

  private renderBoardMarkup(): void {
    const board = this.element<HTMLElement>("#sudoku-board");
    board.innerHTML = Array.from({ length: 81 }, (_, cell) => {
      const notes = Array.from(
        { length: 9 },
        () => '<span class="sudoku-note"></span>',
      ).join("");
      return `<button type="button" class="sudoku-cell" role="gridcell" data-cell="${cell}" aria-selected="false"><span class="sudoku-cell-value"></span><span class="sudoku-notes" aria-hidden="true">${notes}</span></button>`;
    }).join("");
  }

  private renderHistory(history: ClearRecord[]): void {
    const list = this.element<HTMLUListElement>("#clear-history");
    list.replaceChildren();
    for (const record of history.slice(0, 5)) {
      const item = document.createElement("li");
      const title = document.createElement("span");
      title.textContent = `${
        DIFFICULTY_NAMES[record.difficulty]
      } / ミス ${record.mistakes}回 / ${formatTime(record.elapsedSeconds)}`;
      const time = document.createElement("span");
      time.textContent = new Intl.DateTimeFormat("ja-JP", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date(record.completedAt));
      item.append(title, time);
      list.append(item);
    }
    if (history.length === 0) {
      const item = document.createElement("li");
      item.textContent = "クリア履歴はまだありません。";
      list.append(item);
    }
  }

  private renderDownloads(): void {
    const container = this.element<HTMLElement>("#pool-downloads");
    container.replaceChildren();
    for (const [index, pool] of this.generatedPools.entries()) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sudoku-button";
      button.dataset.poolIndex = String(index);
      button.textContent = `${
        DIFFICULTY_NAMES[pool.difficulty]
      } JSONをダウンロード`;
      container.append(button);
    }
  }

  private clearTemporaryEffects(): void {
    globalThis.clearTimeout(this.mistakeTimer);
    this.temporaryMistake = null;
  }

  private clearCurrentGameEffects(): void {
    for (const timer of this.unitTimers.values()) {
      globalThis.clearTimeout(timer);
    }
    this.unitTimers.clear();
    this.root.querySelectorAll(".is-completing").forEach((cell) => {
      cell.classList.remove("is-completing");
    });
  }

  private setStatus(
    message: string,
    kind: "neutral" | "error" | "success" = "neutral",
  ): void {
    const status = this.element<HTMLElement>("#game-status");
    status.textContent = message;
    status.classList.toggle("is-error", kind === "error");
    status.classList.toggle("is-success", kind === "success");
  }

  private poolWarning(): string {
    return this.poolIssues.length > 0
      ? `問題プールの警告: ${this.poolIssues.join(" / ")}`
      : "";
  }

  private cellElement(cell: number): HTMLButtonElement {
    return this.element<HTMLButtonElement>(`[data-cell="${cell}"]`);
  }

  private element<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) {
      throw new Error(`Required Sudoku UI element is missing: ${selector}`);
    }
    return element;
  }
}

function createAppMarkup(): string {
  return `
    <main class="sudoku-shell">
      <header class="sudoku-header">
        <div class="sudoku-heading">
          <h1>数独</h1>
        </div>
        <label class="sudoku-field" for="difficulty-select">
          難易度
          <select class="sudoku-select" id="difficulty-select">
            <option value="beginner">初級</option>
            <option value="intermediate">中級</option>
            <option value="advanced">上級</option>
          </select>
        </label>
      </header>

      <div class="sudoku-layout">
        <section class="sudoku-card sudoku-board-card" aria-label="数独の盤面">
          <div class="sudoku-game-meta" id="game-meta">
            <span>難易度 <strong id="difficulty-label">-</strong></span>
            <span>時間 <strong id="elapsed-time">00:00</strong></span>
            <span>ミス <strong id="mistake-count">0</strong></span>
          </div>
          <div class="sudoku-board" id="sudoku-board" role="grid" aria-label="数独 9行9列"></div>
          <p class="sudoku-status" id="game-status" role="status" aria-live="polite"></p>
        </section>

        <section
          class="sudoku-card sudoku-panel sudoku-number-panel"
          aria-labelledby="number-panel-title"
        >
          <h2 id="number-panel-title">数字</h2>
          <div class="sudoku-number-pad" aria-label="数字入力">
            ${
    Array.from({ length: 9 }, (_, index) => {
      const digit = index + 1;
      return `<button type="button" class="sudoku-number" data-number="${digit}" disabled aria-label="${digit}"><span>${digit}</span><small>残9</small></button>`;
    }).join("")
  }
          </div>
        </section>

        <aside class="sudoku-sidebar" aria-label="ゲーム操作">
          <section class="sudoku-card sudoku-panel">
            <h2>操作</h2>
            <div class="sudoku-toolbar">
              <button class="sudoku-button" type="button" data-action="new-game">新しい問題</button>
              <button class="sudoku-button" type="button" data-action="note-mode" aria-pressed="false">メモ入力: OFF</button>
              <button class="sudoku-button" type="button" data-action="clear">消去</button>
              <button class="sudoku-button" type="button" data-action="undo">Undo</button>
              <button class="sudoku-button" type="button" data-action="reset">リセット</button>
            </div>
            <div class="sudoku-settings">
              <label class="sudoku-setting" for="auto-remove-notes">
                <input id="auto-remove-notes" type="checkbox" checked />
                確定数字のメモを自動削除
              </label>
            </div>
          </section>

          <section class="sudoku-card sudoku-panel">
            <h2>クリア履歴</h2>
            <ul class="sudoku-history" id="clear-history"></ul>
          </section>
        </aside>
      </div>

      <details class="sudoku-admin">
        <summary>開発・問題プール管理</summary>
        <div class="sudoku-admin-controls">
          <label class="sudoku-field" for="pool-difficulty">
            対象
            <select class="sudoku-select" id="pool-difficulty">
              <option value="all">全難易度</option>
              <option value="beginner">初級</option>
              <option value="intermediate">中級</option>
              <option value="advanced">上級</option>
            </select>
          </label>
          <label class="sudoku-field" for="pool-count">
            各難易度の題数
            <input class="sudoku-select" id="pool-count" type="number" min="20" max="30" value="20" />
          </label>
          <button class="sudoku-button" type="button" data-action="generate-pool">プールを再生成</button>
          <button class="sudoku-button" type="button" data-action="cancel-pool" hidden>生成をキャンセル</button>
        </div>
        <div class="sudoku-downloads" id="pool-downloads"></div>
      </details>
    </main>
  `;
}

function gameFromSavedGame(saved: SavedGame): GameState {
  return {
    puzzle: saved.puzzle,
    values: [...saved.values],
    noteMasks: [...saved.noteMasks],
    mistakes: saved.mistakes,
    elapsedSeconds: saved.elapsedSeconds,
    autoRemoveNotes: saved.autoRemoveNotes,
    noteMode: saved.noteMode,
    selectedCell: null,
    completed: saved.values.every((value, index) =>
      value === saved.puzzle.solution[index]
    ),
  };
}

function isDigit(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 9;
}

function isDifficulty(value: string): value is Difficulty {
  return value === "beginner" || value === "intermediate" ||
    value === "advanced";
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function appendNotice(existing: string, next: string): string {
  if (!existing) return next;
  return next ? `${existing} / ${next}` : existing;
}
