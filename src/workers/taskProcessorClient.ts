
import type { Task } from "../types/workspace";
import {
  processTasks,
  type TaskQuery,
  type TaskQueryResult,
} from "./processTasks";
import type { WorkerResponse } from "./taskProcessor.worker";

export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
}

export type WorkerFactory = () => WorkerLike;

export interface TaskProcessorClientOptions {
  workerFactory?: WorkerFactory;
  timeoutMs?: number;
  onError?: (message: string) => void;
}

export class WorkerRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkerRequestError";
  }
}

interface PendingRequest {
  resolve: (result: TaskQueryResult) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class TaskProcessorClient {
  private worker: WorkerLike | null = null;
  private readonly timeoutMs: number;
  private readonly onError?: (message: string) => void;
  private readonly workerFactory: WorkerFactory;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly queries = new Map<number, TaskQuery>();

  private tasks: readonly Task[] = [];
  private nextRequestId = 1;
  private disposed = false;

  constructor(options: TaskProcessorClientOptions = {}) {
    this.timeoutMs = Math.max(1, options.timeoutMs ?? 8_000);
    this.onError = options.onError;

    this.workerFactory =
      options.workerFactory ??
      (() =>
        new Worker(
          new URL("./taskProcessor.worker.ts", import.meta.url),
          { type: "module" },
        ) as unknown as WorkerLike);

    this.startWorker();
  }

  setTasks(tasks: readonly Task[]): void {
    if (this.disposed) return;

    this.tasks = [...tasks];

    if (!this.worker) return;

    try {
      this.worker.postMessage({
        type: "SET_TASKS",
        tasks: [...this.tasks],
      });
    } catch {
      this.switchToFallback(
        new WorkerRequestError("Unable to send tasks to the worker."),
      );
    }
  }

  query(query: TaskQuery): Promise<TaskQueryResult> {
    if (this.disposed) {
      return Promise.reject(
        new WorkerRequestError("Worker client disposed."),
      );
    }

    // Process directly when the worker is unavailable.
    if (!this.worker) {
      return Promise.resolve(processTasks(this.tasks, query));
    }

    const requestId = this.nextRequestId++;

    return new Promise<TaskQueryResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.switchToFallback(
          new WorkerRequestError(
            `Worker did not answer within ${this.timeoutMs}ms.`,
          ),
        );
      }, this.timeoutMs);

      this.pending.set(requestId, { resolve, reject, timer });
      this.queries.set(requestId, query);

      try {
        this.worker?.postMessage({
          type: "QUERY",
          requestId,
          query,
        });
      } catch {
        this.switchToFallback(
          new WorkerRequestError("Unable to send query to the worker."),
        );
      }
    });
  }

  dispose(): void {
    if (this.disposed) return;

    this.disposed = true;
    this.stopWorker();
    this.failAll(new WorkerRequestError("Worker client disposed."));
  }

  private reportError(message: string): void {
    try {
      this.onError?.(message);
    } catch {
      // Error reporting must not interrupt task processing.
    }
  }

  private startWorker(): void {
    if (this.disposed || this.worker) return;

    let worker: WorkerLike | null = null;

    try {
      worker = this.workerFactory();

      worker.onmessage = (event: MessageEvent) => {
        this.handleMessage(event.data as WorkerResponse);
      };

      worker.onerror = (event: ErrorEvent) => {
        this.switchToFallback(
          new WorkerRequestError(
            event.message || "The task worker crashed.",
          ),
        );
      };

      worker.onmessageerror = () => {
        this.switchToFallback(
          new WorkerRequestError(
            "The task worker sent an unreadable message.",
          ),
        );
      };

      this.worker = worker;

      worker.postMessage({
        type: "SET_TASKS",
        tasks: [...this.tasks],
      });
    } catch {
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;

        try {
          worker.terminate();
        } catch {
          // Ignore termination errors during startup cleanup.
        }
      }

      this.worker = null;
      this.reportError(
        "Unable to start the task worker. Using main-thread processing.",
      );
    }
  }

  private stopWorker(): void {
    const worker = this.worker;
    this.worker = null;

    if (!worker) return;

    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;

    try {
      worker.terminate();
    } catch {
      // The worker may already have terminated.
    }
  }

  private handleMessage(message: WorkerResponse): void {
    if (!message || typeof message !== "object") return;

    if (message.type === "READY") return;

    if (message.type === "RESULT") {
      const pending = this.pending.get(message.requestId);
      if (!pending) return;

      clearTimeout(pending.timer);
      this.pending.delete(message.requestId);
      this.queries.delete(message.requestId);

      pending.resolve({
        taskIds: message.taskIds,
        total: message.total,
      });
      return;
    }

    if (message.type === "ERROR") {
      const error = new WorkerRequestError(message.message);

      if (message.requestId !== undefined) {
        const pending = this.pending.get(message.requestId);
        if (!pending) return;

        clearTimeout(pending.timer);
        this.pending.delete(message.requestId);
        this.queries.delete(message.requestId);
        pending.reject(error);
      } else {
        this.switchToFallback(error);
      }
    }
  }

  private switchToFallback(error: Error): void {
    if (this.disposed || !this.worker) return;

    this.reportError(
      `${error.message} Using main-thread processing instead.`,
    );

    this.stopWorker();

    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      this.pending.delete(id);

      try {
        const query = this.queries.get(id);

        if (!query) {
          throw new WorkerRequestError("Query data is unavailable.");
        }

        this.queries.delete(id);
        pending.resolve(processTasks(this.tasks, query));
      } catch (fallbackError) {
        this.queries.delete(id);

        pending.reject(
          fallbackError instanceof Error
            ? fallbackError
            : new WorkerRequestError("Main-thread processing failed."),
        );
      }
    }
  }

  private failAll(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      this.pending.delete(id);
      pending.reject(error);
    }

    this.queries.clear();
  }
}
