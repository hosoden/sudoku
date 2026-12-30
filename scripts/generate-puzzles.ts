import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { generatePuzzle } from "../src/core/generator";
import type { Difficulty, PuzzlePool } from "../src/core/types";

const DIFFICULTIES: Difficulty[] = ["beginner", "intermediate", "advanced"];

interface Arguments {
  count: number;
  difficulty: Difficulty | "all";
  maxAttempts: number;
  output: string;
}

async function main(): Promise<void> {
  const args = parseArguments(process.argv.slice(2));
  const difficulties = args.difficulty === "all"
    ? DIFFICULTIES
    : [args.difficulty];
  const outputDirectory = resolve(args.output);
  await mkdir(outputDirectory, { recursive: true });

  for (const difficulty of difficulties) {
    const puzzles = [];
    for (let index = 0; index < args.count; index += 1) {
      process.stdout.write(
        `Generating ${difficulty} ${index + 1}/${args.count}...\n`,
      );
      puzzles.push(
        generatePuzzle(difficulty, { maxAttempts: args.maxAttempts }),
      );
    }
    const pool: PuzzlePool = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      difficulty,
      puzzles,
    };
    const path = resolve(outputDirectory, `${difficulty}.json`);
    await writeFile(path, `${JSON.stringify(pool, null, 2)}\n`, "utf8");
    process.stdout.write(`Wrote ${path}\n`);
  }
}

function parseArguments(argv: string[]): Arguments {
  let count = 20;
  let difficulty: Difficulty | "all" = "all";
  let maxAttempts = 1000;
  let output = "public/puzzles";

  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index];
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${option}.`);
    }
    index += 1;
    if (option === "--count") {
      count = Number(value);
      if (!Number.isInteger(count) || count < 1) {
        throw new Error("--count must be a positive integer.");
      }
    } else if (option === "--max-attempts") {
      maxAttempts = Number(value);
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
        throw new Error("--max-attempts must be a positive integer.");
      }
    } else if (option === "--difficulty") {
      if (value !== "all" && !DIFFICULTIES.includes(value as Difficulty)) {
        throw new Error(`Unsupported difficulty: ${value}`);
      }
      difficulty = value as Difficulty | "all";
    } else if (option === "--output") {
      output = value;
    } else {
      throw new Error(`Unknown option: ${option}`);
    }
  }

  return { count, difficulty, maxAttempts, output };
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
