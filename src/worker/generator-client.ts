import type { Difficulty, Puzzle, PuzzlePool } from "../core/types";
import type {
  DifficultySelection,
  GeneratorRequest,
  GeneratorResponse,
} from "./protocol";

export interface GenerationProgress {
  completed: number;
  total: number;
  difficulty: Difficulty;
}

export interface GenerationTask<T> {
  requestId: string;
  result: Promise<T>;
  cancel(): void;
}

export interface GeneratePoolOptions {
  difficulty: DifficultySelection;
  count: number;
  maxAttempts?: number;
  onProgress?: (progress: GenerationProgress) => void;
}

type PendingRequest =
  | {
    kind: "puzzle";
    resolve: (puzzle: Puzzle) => void;
    reject: (reason: Error) => void;
  }
  | {
    kind: "pool";
    resolve: (pools: PuzzlePool[]) => void;
    reject: (reason: Error) => void;
    onProgress?: (progress: GenerationProgress) => void;
  };

export class GeneratorClient {
  private readonly worker: Worker;
  private readonly pending = new Map<string, PendingRequest>();
  private sequence = 0;
  private closed = false;

  constructor(
    worker = new Worker(new URL("./generator.worker.ts", import.meta.url), {
      type: "module",
    }),
  ) {
    this.worker = worker;
    this.worker.addEventListener(
      "message",
      (event: MessageEvent<GeneratorResponse>) => {
        this.receive(event.data);
      },
    );
    this.worker.addEventListener("error", (event) => {
      this.closed = true;
      this.worker.terminate();
      this.rejectAll(
        new Error(event.message || "Puzzle generator worker failed."),
      );
    });
    this.worker.addEventListener("messageerror", () => {
      this.closed = true;
      this.worker.terminate();
      this.rejectAll(new Error("Puzzle generator sent an unreadable message."));
    });
  }

  generatePuzzle(
    difficulty: Difficulty,
    maxAttempts = difficulty === "advanced" ? 1000 : 100,
  ): GenerationTask<Puzzle> {
    const requestId = this.nextRequestId();
    let resolveResult!: (puzzle: Puzzle) => void;
    let rejectResult!: (reason: Error) => void;
    const result = new Promise<Puzzle>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    this.pending.set(requestId, {
      kind: "puzzle",
      resolve: resolveResult,
      reject: rejectResult,
    });
    this.post({
      type: "generate-one",
      requestId,
      difficulty,
      maxAttempts,
    });
    return { requestId, result, cancel: () => this.cancel(requestId) };
  }

  generatePool(options: GeneratePoolOptions): GenerationTask<PuzzlePool[]> {
    const requestId = this.nextRequestId();
    let resolveResult!: (pools: PuzzlePool[]) => void;
    let rejectResult!: (reason: Error) => void;
    const result = new Promise<PuzzlePool[]>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    this.pending.set(requestId, {
      kind: "pool",
      resolve: resolveResult,
      reject: rejectResult,
      onProgress: options.onProgress,
    });
    this.post({
      type: "generate-pool",
      requestId,
      difficulty: options.difficulty,
      count: options.count,
      maxAttempts: options.maxAttempts ?? 1000,
    });
    return { requestId, result, cancel: () => this.cancel(requestId) };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.worker.terminate();
    this.rejectAll(new Error("Puzzle generator client was closed."));
  }

  private receive(response: GeneratorResponse): void {
    const pending = this.pending.get(response.requestId);
    if (!pending) return;

    if (response.type === "progress") {
      if (pending.kind === "pool") {
        pending.onProgress?.({
          completed: response.completed,
          total: response.total,
          difficulty: response.difficulty,
        });
      }
      return;
    }

    this.pending.delete(response.requestId);
    if (response.type === "error") {
      pending.reject(new Error(response.message));
    } else if (response.type === "cancelled") {
      pending.reject(new Error("Puzzle generation was cancelled."));
    } else if (response.type === "puzzle-result" && pending.kind === "puzzle") {
      pending.resolve(response.puzzle);
    } else if (response.type === "pool-result" && pending.kind === "pool") {
      pending.resolve(response.pools);
    } else {
      pending.reject(
        new Error("Puzzle generator returned an unexpected response."),
      );
    }
  }

  private cancel(requestId: string): void {
    if (!this.pending.has(requestId) || this.closed) return;
    this.post({ type: "cancel", requestId });
  }

  private post(request: GeneratorRequest): void {
    if (this.closed) {
      const pending = this.pending.get(request.requestId);
      this.pending.delete(request.requestId);
      pending?.reject(new Error("Puzzle generator client is closed."));
      return;
    }
    try {
      this.worker.postMessage(request);
    } catch (error) {
      const pending = this.pending.get(request.requestId);
      this.pending.delete(request.requestId);
      pending?.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  private rejectAll(reason: Error): void {
    for (const pending of this.pending.values()) pending.reject(reason);
    this.pending.clear();
  }

  private nextRequestId(): string {
    this.sequence += 1;
    return `generation-${Date.now().toString(36)}-${
      this.sequence.toString(36)
    }`;
  }
}
