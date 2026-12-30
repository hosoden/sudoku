import type { Board } from "./types";

export const GRID_SIZE = 9;
export const CELL_COUNT = GRID_SIZE * GRID_SIZE;
export const ALL_DIGITS_MASK = (1 << GRID_SIZE) - 1;

export const ROWS: number[][] = Array.from(
  { length: GRID_SIZE },
  (_, row) =>
    Array.from({ length: GRID_SIZE }, (_, column) => row * GRID_SIZE + column),
);

export const COLUMNS: number[][] = Array.from(
  { length: GRID_SIZE },
  (_, column) =>
    Array.from({ length: GRID_SIZE }, (_, row) => row * GRID_SIZE + column),
);

export const BOXES: number[][] = Array.from({ length: GRID_SIZE }, (_, box) => {
  const startRow = Math.floor(box / 3) * 3;
  const startColumn = (box % 3) * 3;
  return Array.from(
    { length: GRID_SIZE },
    (_, offset) =>
      (startRow + Math.floor(offset / 3)) * GRID_SIZE + startColumn +
      (offset % 3),
  );
});

export const UNITS = [...ROWS, ...COLUMNS, ...BOXES];

export function boxIndex(cell: number): number {
  const row = Math.floor(cell / GRID_SIZE);
  const column = cell % GRID_SIZE;
  return Math.floor(row / 3) * 3 + Math.floor(column / 3);
}

export function isBoardShape(board: readonly number[]): boolean {
  return board.length === CELL_COUNT &&
    board.every((value) =>
      Number.isInteger(value) && value >= 0 && value <= GRID_SIZE
    );
}

export function isValidBoard(board: readonly number[]): boolean {
  if (!isBoardShape(board)) return false;

  return UNITS.every((unit) => {
    let seen = 0;
    for (const cell of unit) {
      const value = board[cell];
      if (value === 0) continue;
      const bit = 1 << (value - 1);
      if (seen & bit) return false;
      seen |= bit;
    }
    return true;
  });
}

export function assertBoard(board: readonly number[]): asserts board is Board {
  if (!isBoardShape(board)) {
    throw new Error("A Sudoku board must contain 81 integers from 0 to 9.");
  }
  if (!isValidBoard(board)) {
    throw new Error(
      "The Sudoku board contains duplicate values in a row, column, or box.",
    );
  }
}

export function candidateMask(board: readonly number[], cell: number): number {
  if (!Number.isInteger(cell) || cell < 0 || cell >= CELL_COUNT) {
    throw new RangeError(`Cell index must be between 0 and ${CELL_COUNT - 1}.`);
  }
  if (board[cell] !== 0) return 1 << (board[cell] - 1);

  const row = Math.floor(cell / GRID_SIZE);
  const column = cell % GRID_SIZE;
  let used = 0;
  for (let offset = 0; offset < GRID_SIZE; offset += 1) {
    const rowValue = board[row * GRID_SIZE + offset];
    const columnValue = board[offset * GRID_SIZE + column];
    if (rowValue !== 0) used |= 1 << (rowValue - 1);
    if (columnValue !== 0) used |= 1 << (columnValue - 1);
  }

  for (const boxCell of BOXES[boxIndex(cell)]) {
    const value = board[boxCell];
    if (value !== 0) used |= 1 << (value - 1);
  }
  return ALL_DIGITS_MASK & ~used;
}

export function countClues(board: readonly number[]): number {
  return board.reduce((count, value) => count + Number(value !== 0), 0);
}

export function popcount(mask: number): number {
  let remaining = mask;
  let count = 0;
  while (remaining !== 0) {
    remaining &= remaining - 1;
    count += 1;
  }
  return count;
}

export function digitsInMask(mask: number): number[] {
  const digits: number[] = [];
  for (let digit = 1; digit <= GRID_SIZE; digit += 1) {
    if (mask & (1 << (digit - 1))) digits.push(digit);
  }
  return digits;
}

export function cloneBoard(board: readonly number[]): Board {
  return [...board];
}
