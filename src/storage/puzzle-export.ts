/// <reference lib="dom" />

import { validatePuzzlePool } from "../core/puzzle-validation";
import type { PuzzlePool } from "../core/types";

export function serializePuzzlePool(pool: unknown): string {
  return `${JSON.stringify(validatePuzzlePool(pool), null, 2)}\n`;
}

export function downloadPuzzlePool(pool: unknown): void {
  const validated = validatePuzzlePool(pool);
  const blob = new Blob([`${JSON.stringify(validated, null, 2)}\n`], {
    type: "application/json",
  });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `${validated.difficulty}.json`;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

export function serializePuzzlePools(pools: readonly PuzzlePool[]): string {
  const difficulties = new Set<string>();
  const validated = pools.map((pool) => {
    const result = validatePuzzlePool(pool);
    if (difficulties.has(result.difficulty)) {
      throw new Error(
        `More than one pool was supplied for ${result.difficulty}.`,
      );
    }
    difficulties.add(result.difficulty);
    return result;
  });
  if (validated.length === 0) {
    throw new Error("At least one puzzle pool is required.");
  }
  return `${
    JSON.stringify(
      {
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        pools: validated,
      },
      null,
      2,
    )
  }\n`;
}
