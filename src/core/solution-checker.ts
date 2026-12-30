import {
  ALL_DIGITS_MASK,
  assertBoard,
  GRID_SIZE,
  isValidBoard,
  popcount,
} from "./board";

export function countSolutions(board: readonly number[], limit = 2): number {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("The solution limit must be a positive integer.");
  }
  assertBoard(board);

  const working = [...board];
  const rowMasks = Array<number>(GRID_SIZE).fill(0);
  const columnMasks = Array<number>(GRID_SIZE).fill(0);
  const boxMasks = Array<number>(GRID_SIZE).fill(0);

  for (let cell = 0; cell < working.length; cell += 1) {
    const value = working[cell];
    if (value === 0) continue;
    const bit = 1 << (value - 1);
    const row = Math.floor(cell / GRID_SIZE);
    const column = cell % GRID_SIZE;
    const box = Math.floor(row / 3) * 3 + Math.floor(column / 3);
    rowMasks[row] |= bit;
    columnMasks[column] |= bit;
    boxMasks[box] |= bit;
  }

  let solutions = 0;
  const search = (): void => {
    if (solutions >= limit) return;

    let selectedCell = -1;
    let selectedMask = 0;
    let fewestCandidates = GRID_SIZE + 1;

    for (let cell = 0; cell < working.length; cell += 1) {
      if (working[cell] !== 0) continue;
      const row = Math.floor(cell / GRID_SIZE);
      const column = cell % GRID_SIZE;
      const box = Math.floor(row / 3) * 3 + Math.floor(column / 3);
      const mask = ALL_DIGITS_MASK &
        ~(rowMasks[row] | columnMasks[column] | boxMasks[box]);
      const candidates = popcount(mask);
      if (candidates === 0) return;
      if (candidates < fewestCandidates) {
        selectedCell = cell;
        selectedMask = mask;
        fewestCandidates = candidates;
        if (candidates === 1) break;
      }
    }

    if (selectedCell === -1) {
      solutions += 1;
      return;
    }

    const row = Math.floor(selectedCell / GRID_SIZE);
    const column = selectedCell % GRID_SIZE;
    const box = Math.floor(row / 3) * 3 + Math.floor(column / 3);
    for (let digit = 1; digit <= GRID_SIZE && solutions < limit; digit += 1) {
      const bit = 1 << (digit - 1);
      if (!(selectedMask & bit)) continue;
      working[selectedCell] = digit;
      rowMasks[row] |= bit;
      columnMasks[column] |= bit;
      boxMasks[box] |= bit;

      search();

      working[selectedCell] = 0;
      rowMasks[row] &= ~bit;
      columnMasks[column] &= ~bit;
      boxMasks[box] &= ~bit;
    }
  };

  search();
  return solutions;
}

export function hasUniqueSolution(board: readonly number[]): boolean {
  return countSolutions(board, 2) === 1;
}

export function matchesSolution(
  givens: readonly number[],
  solution: readonly number[],
): boolean {
  return isValidBoard(givens) &&
    isValidBoard(solution) &&
    solution.length === GRID_SIZE * GRID_SIZE &&
    solution.every((value) => value !== 0) &&
    countSolutions(givens, 2) === 1 &&
    givens.every((value, cell) => value === 0 || value === solution[cell]) &&
    countSolutions(solution, 2) === 1;
}
