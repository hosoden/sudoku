import { describe, expect, it } from "vitest";
import { solveLogically } from "../src/core/logic-solver";
import { serializePuzzlePool } from "../src/storage/puzzle-export";
import {
  type SavedGame,
  type StorageLike,
  SudokuStorage,
} from "../src/storage/sudoku-storage";
import { parseGeneratorRequest } from "../src/worker/protocol";
import type { Puzzle, PuzzlePool } from "../src/core/types";

const SOLVED_BOARD = [
  5,
  3,
  4,
  6,
  7,
  8,
  9,
  1,
  2,
  6,
  7,
  2,
  1,
  9,
  5,
  3,
  4,
  8,
  1,
  9,
  8,
  3,
  4,
  2,
  5,
  6,
  7,
  8,
  5,
  9,
  7,
  6,
  1,
  4,
  2,
  3,
  4,
  2,
  6,
  8,
  5,
  3,
  7,
  9,
  1,
  7,
  1,
  3,
  9,
  2,
  4,
  8,
  5,
  6,
  9,
  6,
  1,
  5,
  3,
  7,
  2,
  8,
  4,
  2,
  8,
  7,
  4,
  1,
  9,
  6,
  3,
  5,
  3,
  4,
  5,
  2,
  8,
  6,
  1,
  7,
  9,
];

class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

function createPuzzle(): Puzzle {
  const givens = [...SOLVED_BOARD];
  givens[80] = 0;
  const result = solveLogically(givens);
  return {
    id: "beginner-test",
    difficulty: "beginner",
    givens,
    solution: [...SOLVED_BOARD],
    score: result.score,
    maxTechniqueTier: result.maxTechniqueTier,
  };
}

function createSavedGame(): SavedGame {
  const puzzle = createPuzzle();
  const noteMasks = Array<number>(81).fill(0);
  noteMasks[80] = (1 << 1) | (1 << 3);
  return {
    schemaVersion: 1,
    puzzle,
    values: [...puzzle.givens],
    noteMasks,
    mistakes: 2,
    elapsedSeconds: 125,
    autoRemoveNotes: true,
    noteMode: false,
    savedAt: "2026-12-30T12:00:00.000Z",
  };
}

describe("Sudoku local persistence", () => {
  it("round-trips the current board, notes, settings, and clear history", () => {
    const storage = new SudokuStorage(new MemoryStorage());
    const game = createSavedGame();
    storage.saveCurrentGame(game);
    expect(storage.loadCurrentGame()).toEqual(game);

    storage.saveClearRecord({
      puzzleId: game.puzzle.id,
      difficulty: "beginner",
      completedAt: "2026-12-30T12:30:00.000Z",
      mistakes: 2,
      elapsedSeconds: 125,
    });
    expect(storage.loadClearHistory()).toHaveLength(1);
    expect(storage.loadClearHistory("beginner")).toHaveLength(1);
    expect(storage.loadClearHistory("advanced")).toEqual([]);
  });

  it("rejects corrupted JSON and inconsistent saved boards explicitly", () => {
    const memory = new MemoryStorage();
    const storage = new SudokuStorage(memory);
    memory.setItem("sudoku:v1:current-game", "{invalid");
    expect(() => storage.loadCurrentGame()).toThrow("not valid JSON");

    const game = createSavedGame();
    game.values[80] = 4;
    expect(() => storage.saveCurrentGame(game)).toThrow("valid 81-cell");
  });

  it("removes the current game when asked to reset persistence", () => {
    const storage = new SudokuStorage(new MemoryStorage());
    storage.saveCurrentGame(createSavedGame());
    storage.saveCurrentGame(null);
    expect(storage.loadCurrentGame()).toBeNull();
  });
});

describe("puzzle-pool export validation", () => {
  it("exports a verified pool as formatted JSON", () => {
    const puzzle = createPuzzle();
    const pool: PuzzlePool = {
      schemaVersion: 1,
      generatedAt: "2026-12-30T12:00:00.000Z",
      difficulty: "beginner",
      puzzles: [puzzle],
    };
    const output = serializePuzzlePool(pool);
    expect(output.endsWith("\n")).toBe(true);
    expect(JSON.parse(output)).toEqual(pool);
  });

  it("rejects a pool whose solution does not match its givens", () => {
    const puzzle = createPuzzle();
    puzzle.solution[80] = 1;
    const pool: PuzzlePool = {
      schemaVersion: 1,
      generatedAt: "2026-12-30T12:00:00.000Z",
      difficulty: "beginner",
      puzzles: [puzzle],
    };
    expect(() => serializePuzzlePool(pool)).toThrow();
  });
});

describe("worker request validation", () => {
  it("accepts pool generation options and rejects invalid limits", () => {
    expect(parseGeneratorRequest({
      type: "generate-pool",
      requestId: "test-1",
      difficulty: "all",
      count: 20,
      maxAttempts: 100,
    })).toMatchObject({ type: "generate-pool", count: 20 });

    expect(() =>
      parseGeneratorRequest({
        type: "generate-pool",
        requestId: "test-2",
        difficulty: "all",
        count: 101,
        maxAttempts: 100,
      })
    ).toThrow("invalid options");
  });
});
