import type { Difficulty, Puzzle, PuzzlePool } from "../core/types";

export type DifficultySelection = Difficulty | "all";

export type GeneratorRequest =
  | {
    type: "generate-one";
    requestId: string;
    difficulty: Difficulty;
    maxAttempts: number;
  }
  | {
    type: "generate-pool";
    requestId: string;
    difficulty: DifficultySelection;
    count: number;
    maxAttempts: number;
  }
  | {
    type: "cancel";
    requestId: string;
  };

export type GeneratorResponse =
  | {
    type: "puzzle-result";
    requestId: string;
    puzzle: Puzzle;
  }
  | {
    type: "pool-result";
    requestId: string;
    pools: PuzzlePool[];
  }
  | {
    type: "progress";
    requestId: string;
    completed: number;
    total: number;
    difficulty: Difficulty;
  }
  | {
    type: "cancelled";
    requestId: string;
  }
  | {
    type: "error";
    requestId: string;
    message: string;
  };

export function parseGeneratorRequest(value: unknown): GeneratorRequest {
  if (
    !isRecord(value) || typeof value.requestId !== "string" || !value.requestId
  ) {
    throw new Error("Worker request must include a requestId.");
  }

  if (value.type === "cancel") {
    return { type: "cancel", requestId: value.requestId };
  }
  if (value.type === "generate-one") {
    if (
      !isDifficulty(value.difficulty) ||
      !isPositiveInteger(value.maxAttempts) ||
      value.maxAttempts > 1000
    ) {
      throw new Error(
        "Single-puzzle request has invalid difficulty or retry limit.",
      );
    }
    return {
      type: "generate-one",
      requestId: value.requestId,
      difficulty: value.difficulty,
      maxAttempts: value.maxAttempts,
    };
  }
  if (value.type === "generate-pool") {
    if (
      !(value.difficulty === "all" || isDifficulty(value.difficulty)) ||
      !isPositiveInteger(value.count) ||
      value.count > 100 ||
      !isPositiveInteger(value.maxAttempts) ||
      value.maxAttempts > 1000
    ) {
      throw new Error("Puzzle-pool request has invalid options.");
    }
    return {
      type: "generate-pool",
      requestId: value.requestId,
      difficulty: value.difficulty,
      count: value.count,
      maxAttempts: value.maxAttempts,
    };
  }
  throw new Error("Worker request type is not supported.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDifficulty(value: unknown): value is Difficulty {
  return value === "beginner" || value === "intermediate" ||
    value === "advanced";
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}
