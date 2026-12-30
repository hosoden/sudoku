import { generatePuzzle } from "../core/generator";
import type { Difficulty, Puzzle, PuzzlePool } from "../core/types";
import { parseGeneratorRequest } from "./protocol";
import type { GeneratorRequest, GeneratorResponse } from "./protocol";

interface WorkerScope {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  postMessage(message: GeneratorResponse): void;
}

const workerScope = globalThis as unknown as WorkerScope;
const difficulties: Difficulty[] = ["beginner", "intermediate", "advanced"];
const activeRequests = new Set<string>();
const cancelledRequests = new Set<string>();

workerScope.addEventListener("message", (event) => {
  let request: GeneratorRequest;
  try {
    request = parseGeneratorRequest(event.data);
  } catch (error) {
    const requestId = getRequestId(event.data);
    workerScope.postMessage({
      type: "error",
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
    return;
  }

  if (request.type === "cancel") {
    if (activeRequests.has(request.requestId)) {
      cancelledRequests.add(request.requestId);
    }
    return;
  }
  if (activeRequests.has(request.requestId)) {
    workerScope.postMessage({
      type: "error",
      requestId: request.requestId,
      message: "A request with this id is already running.",
    });
    return;
  }

  activeRequests.add(request.requestId);
  void runRequest(request);
});

async function runRequest(
  request: Exclude<GeneratorRequest, { type: "cancel" }>,
): Promise<void> {
  try {
    if (request.type === "generate-one") {
      const puzzle = generatePuzzle(request.difficulty, {
        maxAttempts: request.maxAttempts,
      });
      if (cancelledRequests.has(request.requestId)) {
        sendCancelled(request.requestId);
      } else {
        workerScope.postMessage({
          type: "puzzle-result",
          requestId: request.requestId,
          puzzle,
        });
      }
      return;
    }

    const selectedDifficulties = request.difficulty === "all"
      ? difficulties
      : [request.difficulty];
    const total = request.count * selectedDifficulties.length;
    let completed = 0;
    const pools: PuzzlePool[] = [];

    for (const difficulty of selectedDifficulties) {
      const puzzles: Puzzle[] = [];
      for (let index = 0; index < request.count; index += 1) {
        if (isCancelled(request.requestId)) {
          sendCancelled(request.requestId);
          return;
        }
        puzzles.push(generatePuzzle(difficulty, {
          maxAttempts: request.maxAttempts,
        }));
        completed += 1;
        workerScope.postMessage({
          type: "progress",
          requestId: request.requestId,
          completed,
          total,
          difficulty,
        });
        await yieldToWorker();
      }
      pools.push({
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        difficulty,
        puzzles,
      });
    }

    if (isCancelled(request.requestId)) {
      sendCancelled(request.requestId);
      return;
    }
    workerScope.postMessage({
      type: "pool-result",
      requestId: request.requestId,
      pools,
    });
  } catch (error) {
    if (isCancelled(request.requestId)) {
      sendCancelled(request.requestId);
    } else {
      workerScope.postMessage({
        type: "error",
        requestId: request.requestId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  } finally {
    activeRequests.delete(request.requestId);
    cancelledRequests.delete(request.requestId);
  }
}

function isCancelled(requestId: string): boolean {
  return cancelledRequests.has(requestId);
}

function sendCancelled(requestId: string): void {
  workerScope.postMessage({ type: "cancelled", requestId });
}

function yieldToWorker(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function getRequestId(value: unknown): string {
  if (typeof value !== "object" || value === null || !("requestId" in value)) {
    return "invalid-request";
  }
  const requestId = value.requestId;
  return typeof requestId === "string" && requestId
    ? requestId
    : "invalid-request";
}
