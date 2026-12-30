export type Board = number[];

export type Difficulty = "beginner" | "intermediate" | "advanced";

export type Technique =
  | "naked-single"
  | "hidden-single"
  | "locked-candidates"
  | "naked-pair"
  | "hidden-pair"
  | "naked-triple"
  | "hidden-triple"
  | "x-wing";

export interface SolveStep {
  technique: Technique;
  score: number;
}

export interface LogicSolveResult {
  solved: boolean;
  board: Board;
  steps: SolveStep[];
  score: number;
  maxTechniqueTier: number;
  reason?: "invalid-board" | "contradiction" | "stuck";
}

export interface Puzzle {
  id: string;
  difficulty: Difficulty;
  givens: Board;
  solution: Board;
  score: number;
  maxTechniqueTier: number;
}

export interface PuzzlePool {
  schemaVersion: 1;
  generatedAt: string;
  difficulty: Difficulty;
  puzzles: Puzzle[];
}
