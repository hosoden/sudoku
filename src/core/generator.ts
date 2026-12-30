import { ALL_DIGITS_MASK, countClues, GRID_SIZE, popcount } from "./board";
import { DIFFICULTY_CONFIG, meetsDifficulty } from "./difficulty";
import { solveLogically } from "./logic-solver";
import { hasUniqueSolution } from "./solution-checker";
import type { Board, Difficulty, Puzzle } from "./types";

export interface GeneratePuzzleOptions {
  random?: () => number;
  maxAttempts?: number;
}

export function generateSolvedBoard(random: () => number = Math.random): Board {
  const board = Array<number>(GRID_SIZE * GRID_SIZE).fill(0);
  if (!fillBoard(board, random)) {
    throw new Error("Unable to generate a completed Sudoku board.");
  }
  return board;
}

export function generatePuzzle(
  difficulty: Difficulty,
  options: GeneratePuzzleOptions = {},
): Puzzle {
  const random = options.random ?? Math.random;
  const maxAttempts = options.maxAttempts ??
    (difficulty === "advanced" ? 1000 : 100);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError("maxAttempts must be a positive integer.");
  }

  const config = DIFFICULTY_CONFIG[difficulty];
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const solution = generateSolvedBoard(random);
    const givens = [...solution];
    const removalOrder = shuffledIndices(random);

    for (const cell of removalOrder) {
      if (countClues(givens) <= config.targetClues) break;
      const value = givens[cell];
      givens[cell] = 0;
      if (!hasUniqueSolution(givens)) {
        givens[cell] = value;
      }
    }

    if (countClues(givens) !== config.targetClues) continue;
    const result = solveLogically(givens);
    if (!meetsDifficulty(result, difficulty, givens)) continue;
    if (!result.board.every((value, cell) => value === solution[cell])) {
      continue;
    }

    return {
      id: `${difficulty}-${randomId(random)}`,
      difficulty,
      givens,
      solution,
      score: result.score,
      maxTechniqueTier: result.maxTechniqueTier,
    };
  }

  throw new Error(
    `Could not generate a ${difficulty} puzzle after ${maxAttempts} attempts. ` +
      "Use a validated puzzle pool or increase the retry limit.",
  );
}

function fillBoard(board: Board, random: () => number): boolean {
  let selectedCell = -1;
  let selectedMask = 0;
  let minimumCandidates = GRID_SIZE + 1;

  for (let cell = 0; cell < board.length; cell += 1) {
    if (board[cell] !== 0) continue;
    const mask = availableMask(board, cell);
    const count = popcount(mask);
    if (count === 0) return false;
    if (count < minimumCandidates) {
      selectedCell = cell;
      selectedMask = mask;
      minimumCandidates = count;
      if (count === 1) break;
    }
  }
  if (selectedCell === -1) return true;

  const digits: number[] = [];
  for (let digit = 1; digit <= GRID_SIZE; digit += 1) {
    if (selectedMask & (1 << (digit - 1))) digits.push(digit);
  }
  shuffle(digits, random);

  for (const digit of digits) {
    board[selectedCell] = digit;
    if (fillBoard(board, random)) return true;
    board[selectedCell] = 0;
  }
  return false;
}

function availableMask(board: readonly number[], cell: number): number {
  const row = Math.floor(cell / GRID_SIZE);
  const column = cell % GRID_SIZE;
  let used = 0;
  for (let offset = 0; offset < GRID_SIZE; offset += 1) {
    const rowValue = board[row * GRID_SIZE + offset];
    const columnValue = board[offset * GRID_SIZE + column];
    if (rowValue !== 0) used |= 1 << (rowValue - 1);
    if (columnValue !== 0) used |= 1 << (columnValue - 1);
  }
  const boxRow = Math.floor(row / 3) * 3;
  const boxColumn = Math.floor(column / 3) * 3;
  for (let rowOffset = 0; rowOffset < 3; rowOffset += 1) {
    for (let columnOffset = 0; columnOffset < 3; columnOffset += 1) {
      const value =
        board[(boxRow + rowOffset) * GRID_SIZE + boxColumn + columnOffset];
      if (value !== 0) used |= 1 << (value - 1);
    }
  }
  return ALL_DIGITS_MASK & ~used;
}

function shuffledIndices(random: () => number): number[] {
  return shuffle(
    Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, index) => index),
    random,
  );
}

function shuffle<T>(values: T[], random: () => number): T[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [values[index], values[swapIndex]] = [values[swapIndex], values[index]];
  }
  return values;
}

function randomId(random: () => number): string {
  return Math.floor(random() * Number.MAX_SAFE_INTEGER).toString(36);
}
