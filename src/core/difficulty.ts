import { countClues } from "./board";
import { solveLogically } from "./logic-solver";
import type { Difficulty, LogicSolveResult } from "./types";

export interface DifficultyConfig {
  targetClues: number;
  minimumTechniqueTier: number;
  minimumScore: number;
}

export const DIFFICULTY_CONFIG: Record<Difficulty, DifficultyConfig> = {
  beginner: { targetClues: 40, minimumTechniqueTier: 1, minimumScore: 0 },
  intermediate: { targetClues: 34, minimumTechniqueTier: 1, minimumScore: 45 },
  advanced: { targetClues: 29, minimumTechniqueTier: 3, minimumScore: 0 },
};

export function classifyDifficulty(
  result: LogicSolveResult,
): Difficulty | null {
  if (!result.solved) return null;
  if (result.maxTechniqueTier >= 3 || result.score >= 160) return "advanced";
  if (result.maxTechniqueTier >= 2 || result.score >= 45) {
    return "intermediate";
  }
  return "beginner";
}

export function meetsDifficulty(
  result: LogicSolveResult,
  target: Difficulty,
  givens: readonly number[],
): boolean {
  const config = DIFFICULTY_CONFIG[target];
  return classifyDifficulty(result) === target &&
    result.maxTechniqueTier >= config.minimumTechniqueTier &&
    result.score >= config.minimumScore &&
    countClues(givens) === config.targetClues;
}

export function assessDifficulty(board: readonly number[]): Difficulty | null {
  return classifyDifficulty(solveLogically(board));
}
