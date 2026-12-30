import { ALL_DIGITS_MASK, isBoardShape, isValidBoard } from "../core/board";
import { validatePuzzle } from "../core/puzzle-validation";
import type { Difficulty, Puzzle } from "../core/types";

const CURRENT_GAME_KEY = "sudoku:v1:current-game";
const CLEAR_HISTORY_KEY = "sudoku:v1:clear-history";
const MAX_CLEAR_RECORDS = 100;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SavedGame {
  schemaVersion: 1;
  puzzle: Puzzle;
  values: number[];
  noteMasks: number[];
  mistakes: number;
  elapsedSeconds: number;
  autoRemoveNotes: boolean;
  noteMode: boolean;
  savedAt: string;
}

export interface ClearRecord {
  puzzleId: string;
  difficulty: Difficulty;
  completedAt: string;
  mistakes: number;
  elapsedSeconds: number;
}

export class SudokuStorage {
  private readonly storage: StorageLike;

  constructor(storage: StorageLike = getBrowserStorage()) {
    this.storage = storage;
  }

  loadCurrentGame(): SavedGame | null {
    const raw = this.storage.getItem(CURRENT_GAME_KEY);
    if (raw === null) return null;
    return validateSavedGame(parseJson(raw, CURRENT_GAME_KEY));
  }

  saveCurrentGame(game: SavedGame | null): void {
    if (game === null) {
      this.storage.removeItem(CURRENT_GAME_KEY);
      return;
    }
    const validated = validateSavedGame(game);
    this.storage.setItem(CURRENT_GAME_KEY, JSON.stringify(validated));
  }

  loadClearHistory(difficulty?: Difficulty): ClearRecord[] {
    const raw = this.storage.getItem(CLEAR_HISTORY_KEY);
    if (raw === null) return [];
    const value = parseJson(raw, CLEAR_HISTORY_KEY);
    if (!Array.isArray(value)) {
      throw new Error("Saved clear history must be an array.");
    }
    const records = value.map((record, index) => {
      try {
        return validateClearRecord(record);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Invalid clear-history record at index ${index}: ${message}`,
          {
            cause: error,
          },
        );
      }
    });
    return difficulty
      ? records.filter((record) => record.difficulty === difficulty)
      : records;
  }

  saveClearRecord(record: ClearRecord): void {
    const validated = validateClearRecord(record);
    const history = this.loadClearHistory();
    const next = [validated, ...history].slice(0, MAX_CLEAR_RECORDS);
    this.storage.setItem(CLEAR_HISTORY_KEY, JSON.stringify(next));
  }
}

export function validateSavedGame(value: unknown): SavedGame {
  if (!isRecord(value) || value.schemaVersion !== 1) {
    throw new Error("Saved game has an unsupported or invalid schema.");
  }
  const puzzle = validatePuzzle(value.puzzle);
  if (!isNumberArray(value.values)) {
    throw new Error("Saved game values must be a numeric array.");
  }
  const values = value.values;
  if (!isBoardShape(values) || !isValidBoard(values)) {
    throw new Error("Saved game values must be a valid 81-cell Sudoku board.");
  }
  if (
    values.some((digit, cell) =>
      (puzzle.givens[cell] !== 0 && digit !== puzzle.givens[cell]) ||
      (digit !== 0 && digit !== puzzle.solution[cell])
    )
  ) {
    throw new Error(
      "Saved game values do not match the puzzle givens and solution.",
    );
  }
  if (
    !isNumberArray(value.noteMasks)
  ) {
    throw new Error("Saved game notes must be numeric candidate masks.");
  }
  const noteMasks = value.noteMasks;
  if (
    noteMasks.length !== 81 ||
    noteMasks.some((mask, cell) =>
      !Number.isInteger(mask) ||
      mask < 0 ||
      mask > ALL_DIGITS_MASK ||
      ((puzzle.givens[cell] !== 0 || values[cell] !== 0) && mask !== 0)
    )
  ) {
    throw new Error(
      "Saved game notes must be valid candidate masks for empty cells.",
    );
  }
  if (!isNonNegativeInteger(value.mistakes)) {
    throw new Error("Saved game mistakes must be a non-negative integer.");
  }
  if (!isNonNegativeInteger(value.elapsedSeconds)) {
    throw new Error(
      "Saved game elapsedSeconds must be a non-negative integer.",
    );
  }
  if (
    typeof value.autoRemoveNotes !== "boolean" ||
    typeof value.noteMode !== "boolean"
  ) {
    throw new Error("Saved game note settings must be boolean values.");
  }
  if (typeof value.savedAt !== "string" || !isCanonicalDate(value.savedAt)) {
    throw new Error("Saved game savedAt must be a canonical ISO date.");
  }

  return {
    schemaVersion: 1,
    puzzle,
    values: [...values],
    noteMasks: [...noteMasks],
    mistakes: value.mistakes,
    elapsedSeconds: value.elapsedSeconds,
    autoRemoveNotes: value.autoRemoveNotes,
    noteMode: value.noteMode,
    savedAt: value.savedAt,
  };
}

function validateClearRecord(value: unknown): ClearRecord {
  if (!isRecord(value)) {
    throw new Error("Clear-history record must be an object.");
  }
  if (
    typeof value.puzzleId !== "string" || value.puzzleId.trim().length === 0
  ) {
    throw new Error("Clear-history puzzleId must be a non-empty string.");
  }
  if (
    value.difficulty !== "beginner" &&
    value.difficulty !== "intermediate" &&
    value.difficulty !== "advanced"
  ) {
    throw new Error("Clear-history difficulty is invalid.");
  }
  if (
    typeof value.completedAt !== "string" || !isCanonicalDate(value.completedAt)
  ) {
    throw new Error("Clear-history completedAt must be a canonical ISO date.");
  }
  if (
    !isNonNegativeInteger(value.mistakes) ||
    !isNonNegativeInteger(value.elapsedSeconds)
  ) {
    throw new Error("Clear-history counters must be non-negative integers.");
  }
  return {
    puzzleId: value.puzzleId,
    difficulty: value.difficulty,
    completedAt: value.completedAt,
    mistakes: value.mistakes,
    elapsedSeconds: value.elapsedSeconds,
  };
}

function parseJson(raw: string, key: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(`Stored value for ${key} is not valid JSON.`, {
      cause: error,
    });
  }
}

function getBrowserStorage(): StorageLike {
  if (typeof globalThis.localStorage === "undefined") {
    throw new Error("localStorage is not available in this environment.");
  }
  return globalThis.localStorage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) &&
    value.every((item) => typeof item === "number");
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isCanonicalDate(value: string): boolean {
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}
