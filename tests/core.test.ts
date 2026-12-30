import { describe, expect, it } from "vitest";
import { countClues, isValidBoard } from "../src/core/board";
import { classifyDifficulty, meetsDifficulty } from "../src/core/difficulty";
import { generateSolvedBoard } from "../src/core/generator";
import { solveLogically } from "../src/core/logic-solver";
import {
  countSolutions,
  hasUniqueSolution,
  matchesSolution,
} from "../src/core/solution-checker";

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

describe("Sudoku board validation", () => {
  it("counts clues and rejects malformed or contradictory boards", () => {
    const oneBlank = [...SOLVED_BOARD];
    oneBlank[80] = 0;
    expect(countClues(oneBlank)).toBe(80);
    expect(isValidBoard(oneBlank)).toBe(true);
    expect(isValidBoard([...oneBlank, 0])).toBe(false);
    expect(isValidBoard([...oneBlank.slice(0, 80), 10])).toBe(false);

    const duplicate = [...SOLVED_BOARD];
    duplicate[0] = 3;
    expect(isValidBoard(duplicate)).toBe(false);
  });
});

describe("solution checking", () => {
  it("counts one solution and detects an underconstrained puzzle", () => {
    const oneBlank = [...SOLVED_BOARD];
    oneBlank[80] = 0;
    expect(countSolutions(oneBlank)).toBe(1);
    expect(hasUniqueSolution(oneBlank)).toBe(true);
    expect(matchesSolution(oneBlank, SOLVED_BOARD)).toBe(true);
    expect(countSolutions(Array<number>(81).fill(0))).toBe(2);
  });

  it("rejects an invalid solution limit", () => {
    expect(() => countSolutions(SOLVED_BOARD, 0)).toThrow(RangeError);
  });
});

describe("logical solver and difficulty", () => {
  it("completes a one-cell puzzle with a single", () => {
    const oneBlank = [...SOLVED_BOARD];
    oneBlank[80] = 0;
    const result = solveLogically(oneBlank);
    expect(result.solved).toBe(true);
    expect(result.board).toEqual(SOLVED_BOARD);
    expect(result.steps).toEqual([{ technique: "naked-single", score: 1 }]);
    expect(classifyDifficulty(result)).toBe("beginner");
    expect(meetsDifficulty(result, "beginner", oneBlank)).toBe(false);
  });

  it("classifies a long singles-only solve by cumulative effort", () => {
    const easyPuzzle = [
      5,
      3,
      0,
      0,
      7,
      0,
      0,
      0,
      0,
      6,
      0,
      0,
      1,
      9,
      5,
      0,
      0,
      0,
      0,
      9,
      8,
      0,
      0,
      0,
      0,
      6,
      0,
      8,
      0,
      0,
      0,
      6,
      0,
      0,
      0,
      3,
      4,
      0,
      0,
      8,
      0,
      3,
      0,
      0,
      1,
      7,
      0,
      0,
      0,
      2,
      0,
      0,
      0,
      6,
      0,
      6,
      0,
      0,
      0,
      0,
      2,
      8,
      0,
      0,
      0,
      0,
      4,
      1,
      9,
      0,
      0,
      5,
      0,
      0,
      0,
      0,
      8,
      0,
      0,
      7,
      9,
    ];
    const result = solveLogically(easyPuzzle);
    expect(result.solved).toBe(true);
    expect(result.maxTechniqueTier).toBe(1);
    expect(result.score).toBeGreaterThanOrEqual(45);
    expect(classifyDifficulty(result)).toBe("intermediate");
  });

  it("returns an explicit result for invalid and logically stuck boards", () => {
    const invalid = [...SOLVED_BOARD];
    invalid[0] = 3;
    expect(solveLogically(invalid).reason).toBe("invalid-board");

    const empty = Array<number>(81).fill(0);
    expect(solveLogically(empty).reason).toBe("stuck");
  });
});

describe("random completed board generation", () => {
  it("creates a valid complete board", () => {
    const board = generateSolvedBoard(() => 0.5);
    expect(board).toHaveLength(81);
    expect(board.every((value) => value >= 1 && value <= 9)).toBe(true);
    expect(isValidBoard(board)).toBe(true);
  });
});
