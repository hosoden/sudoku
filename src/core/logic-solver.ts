import {
  ALL_DIGITS_MASK,
  BOXES,
  boxIndex,
  COLUMNS,
  digitsInMask,
  GRID_SIZE,
  isValidBoard,
  popcount,
  ROWS,
  UNITS,
} from "./board";
import type { LogicSolveResult, Technique } from "./types";

const TECHNIQUE_TIER: Record<Technique, number> = {
  "naked-single": 1,
  "hidden-single": 1,
  "locked-candidates": 2,
  "naked-pair": 2,
  "hidden-pair": 2,
  "naked-triple": 3,
  "hidden-triple": 3,
  "x-wing": 4,
};

const TECHNIQUE_SCORE: Record<Technique, number> = {
  "naked-single": 1,
  "hidden-single": 1,
  "locked-candidates": 3,
  "naked-pair": 4,
  "hidden-pair": 4,
  "naked-triple": 7,
  "hidden-triple": 7,
  "x-wing": 12,
};

export function solveLogically(input: readonly number[]): LogicSolveResult {
  if (!isValidBoard(input)) {
    return {
      solved: false,
      board: [...input],
      steps: [],
      score: 0,
      maxTechniqueTier: 0,
      reason: "invalid-board",
    };
  }

  const board = [...input];
  const candidates = board.map((value, cell) =>
    value === 0 ? initialCandidates(board, cell) : 1 << (value - 1)
  );
  const steps: LogicSolveResult["steps"] = [];
  let contradiction = candidates.some((mask, cell) =>
    board[cell] === 0 && mask === 0
  );

  const record = (technique: Technique): void => {
    steps.push({ technique, score: TECHNIQUE_SCORE[technique] });
  };

  const eliminate = (cell: number, removeMask: number): boolean => {
    if (board[cell] !== 0) return false;
    const next = candidates[cell] & ~removeMask;
    if (next === candidates[cell]) return false;
    candidates[cell] = next;
    if (next === 0) contradiction = true;
    return true;
  };

  const assign = (cell: number, digit: number): boolean => {
    const bit = 1 << (digit - 1);
    if (board[cell] !== 0 || !(candidates[cell] & bit)) {
      contradiction = true;
      return false;
    }
    board[cell] = digit;
    candidates[cell] = bit;
    for (const peer of peers(cell)) {
      if (board[peer] === digit) {
        contradiction = true;
        return false;
      }
      if (board[peer] === 0) eliminate(peer, bit);
    }
    return true;
  };

  const applySingles = (): boolean => {
    for (let cell = 0; cell < board.length; cell += 1) {
      if (board[cell] === 0 && popcount(candidates[cell]) === 1) {
        const digit = digitsInMask(candidates[cell])[0];
        record("naked-single");
        assign(cell, digit);
        return true;
      }
    }

    for (const unit of UNITS) {
      let placedMask = 0;
      for (const cell of unit) {
        if (board[cell] !== 0) placedMask |= 1 << (board[cell] - 1);
      }
      for (let digit = 1; digit <= GRID_SIZE; digit += 1) {
        const bit = 1 << (digit - 1);
        if (placedMask & bit) continue;
        const positions = unit.filter((cell) =>
          board[cell] === 0 && (candidates[cell] & bit)
        );
        if (positions.length === 0) {
          contradiction = true;
          return false;
        }
        if (positions.length === 1) {
          record("hidden-single");
          assign(positions[0], digit);
          return true;
        }
      }
    }
    return false;
  };

  const applyLockedCandidates = (): boolean => {
    for (let box = 0; box < BOXES.length; box += 1) {
      for (let digit = 1; digit <= GRID_SIZE; digit += 1) {
        const bit = 1 << (digit - 1);
        const positions = BOXES[box].filter((cell) =>
          board[cell] === 0 && (candidates[cell] & bit)
        );
        if (positions.length < 2) continue;

        const rows = new Set(
          positions.map((cell) => Math.floor(cell / GRID_SIZE)),
        );
        if (rows.size === 1) {
          const row = [...rows][0];
          for (const cell of ROWS[row]) {
            if (boxIndex(cell) !== box && eliminate(cell, bit)) {
              record("locked-candidates");
              return true;
            }
          }
        }
        const columns = new Set(positions.map((cell) => cell % GRID_SIZE));
        if (columns.size === 1) {
          const column = [...columns][0];
          for (const cell of COLUMNS[column]) {
            if (boxIndex(cell) !== box && eliminate(cell, bit)) {
              record("locked-candidates");
              return true;
            }
          }
        }
      }
    }

    for (const unit of [...ROWS, ...COLUMNS]) {
      for (let digit = 1; digit <= GRID_SIZE; digit += 1) {
        const bit = 1 << (digit - 1);
        const positions = unit.filter((cell) =>
          board[cell] === 0 && (candidates[cell] & bit)
        );
        if (positions.length < 2) continue;
        const box = boxIndex(positions[0]);
        if (!positions.every((cell) => boxIndex(cell) === box)) continue;
        for (const cell of BOXES[box]) {
          if (!unit.includes(cell) && eliminate(cell, bit)) {
            record("locked-candidates");
            return true;
          }
        }
      }
    }
    return false;
  };

  const applyNakedSubsets = (): boolean => {
    for (const unit of UNITS) {
      const cells = unit.filter((cell) => board[cell] === 0);
      for (const size of [2, 3] as const) {
        const eligible = cells.filter((cell) => {
          const count = popcount(candidates[cell]);
          return count >= 2 && count <= size;
        });
        const chosen: number[] = [];
        const search = (start: number, union: number): boolean => {
          if (chosen.length === size) {
            if (popcount(union) !== size) return false;
            for (const cell of cells) {
              if (!chosen.includes(cell) && eliminate(cell, union)) {
                record(size === 2 ? "naked-pair" : "naked-triple");
                return true;
              }
            }
            return false;
          }
          for (let index = start; index < eligible.length; index += 1) {
            chosen.push(eligible[index]);
            if (search(index + 1, union | candidates[eligible[index]])) {
              return true;
            }
            chosen.pop();
          }
          return false;
        };
        if (search(0, 0)) return true;
        if (contradiction) return false;
      }
    }
    return false;
  };

  const applyHiddenSubsets = (): boolean => {
    for (const unit of UNITS) {
      for (const size of [2, 3] as const) {
        const chosen: number[] = [];
        const search = (start: number, positionMask: number): boolean => {
          if (chosen.length === size) {
            if (popcount(positionMask) !== size) return false;
            const allowedMask = chosen.reduce(
              (mask, digit) => mask | (1 << (digit - 1)),
              0,
            );
            for (const cell of unit) {
              if (
                !(positionMask & (1 << unit.indexOf(cell))) || board[cell] !== 0
              ) continue;
              const next = candidates[cell] & allowedMask;
              if (next !== candidates[cell]) {
                candidates[cell] = next;
                if (next === 0) contradiction = true;
                record(size === 2 ? "hidden-pair" : "hidden-triple");
                return true;
              }
            }
            return false;
          }
          for (let digit = start; digit <= GRID_SIZE; digit += 1) {
            const bit = 1 << (digit - 1);
            const positions = unit.reduce(
              (mask, cell, index) =>
                board[cell] === 0 && (candidates[cell] & bit)
                  ? mask | (1 << index)
                  : mask,
              0,
            );
            if (positions === 0) continue;
            chosen.push(digit);
            if (search(digit + 1, positionMask | positions)) return true;
            chosen.pop();
          }
          return false;
        };
        if (search(1, 0)) return true;
        if (contradiction) return false;
      }
    }
    return false;
  };

  const applyXWing = (): boolean => {
    for (let digit = 1; digit <= GRID_SIZE; digit += 1) {
      const bit = 1 << (digit - 1);
      for (const lines of [ROWS, COLUMNS]) {
        const pairs = lines.map((line) =>
          line.filter((cell) => board[cell] === 0 && (candidates[cell] & bit))
        );
        for (let first = 0; first < GRID_SIZE; first += 1) {
          if (pairs[first].length !== 2) continue;
          const positions = pairs[first].map((cell) =>
            lines === ROWS ? cell % GRID_SIZE : Math.floor(cell / GRID_SIZE)
          );
          for (let second = first + 1; second < GRID_SIZE; second += 1) {
            if (pairs[second].length !== 2) continue;
            const other = pairs[second].map((cell) =>
              lines === ROWS ? cell % GRID_SIZE : Math.floor(cell / GRID_SIZE)
            );
            if (positions[0] !== other[0] || positions[1] !== other[1]) {
              continue;
            }
            for (let line = 0; line < GRID_SIZE; line += 1) {
              if (line === first || line === second) continue;
              for (const position of positions) {
                const cell = lines === ROWS
                  ? line * GRID_SIZE + position
                  : position * GRID_SIZE + line;
                if (eliminate(cell, bit)) {
                  record("x-wing");
                  return true;
                }
              }
            }
          }
        }
      }
    }
    return false;
  };

  let iterations = 0;
  while (
    !contradiction && board.some((value) => value === 0) && iterations < 1000
  ) {
    iterations += 1;
    const changed = applySingles() ||
      applyLockedCandidates() ||
      applyNakedSubsets() ||
      applyHiddenSubsets() ||
      applyXWing();
    if (!changed) break;
  }

  const score = steps.reduce((total, step) => total + step.score, 0);
  const maxTechniqueTier = steps.reduce(
    (maximum, step) => Math.max(maximum, TECHNIQUE_TIER[step.technique]),
    0,
  );
  const solved = !contradiction && board.every((value) => value !== 0);
  return {
    solved,
    board,
    steps,
    score,
    maxTechniqueTier,
    ...(!solved
      ? { reason: contradiction ? "contradiction" as const : "stuck" as const }
      : {}),
  };
}

function initialCandidates(board: readonly number[], cell: number): number {
  let used = 0;
  const row = ROWS[Math.floor(cell / GRID_SIZE)];
  const column = COLUMNS[cell % GRID_SIZE];
  const box = BOXES[boxIndex(cell)];
  for (const peer of [...row, ...column, ...box]) {
    const value = board[peer];
    if (value !== 0) used |= 1 << (value - 1);
  }
  return ALL_DIGITS_MASK & ~used;
}

function peers(cell: number): number[] {
  const row = Math.floor(cell / GRID_SIZE);
  const column = cell % GRID_SIZE;
  return [
    ...new Set([...ROWS[row], ...COLUMNS[column], ...BOXES[boxIndex(cell)]]),
  ]
    .filter((peer) => peer !== cell);
}
