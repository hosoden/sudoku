import { isValidBoard } from "./board";
import { classifyDifficulty } from "./difficulty";
import { solveLogically } from "./logic-solver";
import { matchesSolution } from "./solution-checker";
import type { Difficulty, Puzzle, PuzzlePool } from "./types";

const DIFFICULTIES: Difficulty[] = ["beginner", "intermediate", "advanced"];

export function isDifficulty(value: unknown): value is Difficulty {
  return DIFFICULTIES.includes(value as Difficulty);
}

export function validatePuzzle(value: unknown): Puzzle {
  if (!isRecord(value)) throw new Error("Puzzle must be an object.");
  if (typeof value.id !== "string" || value.id.trim().length === 0) {
    throw new Error("Puzzle id must be a non-empty string.");
  }
  if (!isDifficulty(value.difficulty)) {
    throw new Error(`Puzzle ${value.id} has an unsupported difficulty.`);
  }
  if (!isNumberArray(value.givens) || !isNumberArray(value.solution)) {
    throw new Error(
      `Puzzle ${value.id} must contain numeric givens and solution arrays.`,
    );
  }
  const givens = value.givens;
  const solution = value.solution;
  if (!isValidBoard(givens) || !isValidBoard(solution)) {
    throw new Error(`Puzzle ${value.id} contains an invalid Sudoku board.`);
  }
  if (solution.some((digit) => digit === 0)) {
    throw new Error(`Puzzle ${value.id} solution must be complete.`);
  }
  if (!Number.isInteger(value.score) || (value.score as number) < 0) {
    throw new Error(`Puzzle ${value.id} has an invalid logic score.`);
  }
  if (
    !Number.isInteger(value.maxTechniqueTier) ||
    (value.maxTechniqueTier as number) < 0
  ) {
    throw new Error(`Puzzle ${value.id} has an invalid technique tier.`);
  }
  if (!matchesSolution(givens, solution)) {
    throw new Error(
      `Puzzle ${value.id} is not a uniquely solvable puzzle matching its solution.`,
    );
  }

  const result = solveLogically(givens);
  if (
    !result.solved ||
    result.board.some((digit, cell) => digit !== solution[cell])
  ) {
    throw new Error(
      `Puzzle ${value.id} cannot be completed by the supported logical solver.`,
    );
  }
  if (
    result.score !== value.score ||
    result.maxTechniqueTier !== value.maxTechniqueTier ||
    classifyDifficulty(result) !== value.difficulty
  ) {
    throw new Error(`Puzzle ${value.id} has inconsistent difficulty metadata.`);
  }

  return {
    id: value.id,
    difficulty: value.difficulty,
    givens: [...givens],
    solution: [...solution],
    score: value.score,
    maxTechniqueTier: value.maxTechniqueTier,
  };
}

export function validatePuzzlePool(value: unknown): PuzzlePool {
  if (!isRecord(value)) throw new Error("Puzzle pool must be an object.");
  if (value.schemaVersion !== 1) {
    throw new Error("Puzzle pool has an unsupported schema version.");
  }
  if (
    typeof value.generatedAt !== "string" || !isCanonicalDate(value.generatedAt)
  ) {
    throw new Error("Puzzle pool generatedAt must be a canonical ISO date.");
  }
  if (!isDifficulty(value.difficulty)) {
    throw new Error("Puzzle pool has an unsupported difficulty.");
  }
  if (!Array.isArray(value.puzzles) || value.puzzles.length === 0) {
    throw new Error("Puzzle pool must contain at least one puzzle.");
  }

  const ids = new Set<string>();
  const puzzles = value.puzzles.map((entry, index) => {
    let puzzle: Puzzle;
    try {
      puzzle = validatePuzzle(entry);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid puzzle at index ${index}: ${message}`, {
        cause: error,
      });
    }
    if (puzzle.difficulty !== value.difficulty) {
      throw new Error(
        `Puzzle ${puzzle.id} does not match its pool difficulty.`,
      );
    }
    if (ids.has(puzzle.id)) {
      throw new Error(`Puzzle pool contains duplicate id ${puzzle.id}.`);
    }
    ids.add(puzzle.id);
    return puzzle;
  });

  return {
    schemaVersion: 1,
    generatedAt: value.generatedAt,
    difficulty: value.difficulty,
    puzzles,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) &&
    value.every((item) => typeof item === "number");
}

function isCanonicalDate(value: string): boolean {
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}
