import type { Task } from "../types/workspace";
import type { TaskQuery, TaskQueryResult } from "./processTasks";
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

/*
 * Promise-based wrapper around the worker. Keeps request ids, timeouts
 * and error propagation out of React components.
 */
export class TaskProcessorClient {
  private readonly worker: WorkerLike;
  private readonly timeoutMs: number;
  private readonly onError?: (message: string) => void;
  private readonly pending = new Map<number, PendingRequest>();
  private nextRequestId = 1;
  private disposed = false;

  constructor(options: TaskProcessorClientOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.onError = options.onError;
    this.worker =
      options.workerFactory?.() ??
      (new Worker(new URL("./taskProcessor.worker.ts", import.meta.url), {
        type: "module",
      }) as unknown as WorkerLike);

    this.worker.onmessage = (event: MessageEvent) => {
      this.handleMessage(event.data as WorkerResponse);
    };
    this.worker.onerror = (event: ErrorEvent) => {
      const message = event.message || "The task worker crashed.";
      this.failAll(new WorkerRequestError(message));
    };
    this.worker.onmessageerror = () => {
      this.failAll(
        new WorkerRequestError("The task worker sent an unreadable message."),
      );
    };
  }

  setTasks(tasks: readonly Task[]): void {
    if (this.disposed) return;
    this.worker.postMessage({ type: "SET_TASKS", tasks: [...tasks] });
  }

  query(query: TaskQuery): Promise<TaskQueryResult> {
    if (this.disposed) {
      return Promise.reject(new WorkerRequestError("Worker client disposed."));
    }

    const requestId = this.nextRequestId;
    this.nextRequestId += 1;

    return new Promise<TaskQueryResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(
          new WorkerRequestError(
            `Worker did not answer within ${this.timeoutMs}ms.`,
          ),
        );
      }, this.timeoutMs);

      this.pending.set(requestId, { resolve, reject, timer });
      this.worker.postMessage({
        type: "QUERY",
        requestId,
        query,
      });
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.failAll(new WorkerRequestError("Worker client disposed."));
    this.worker.terminate();
  }

  private handleMessage(message: WorkerResponse): void {
    if (!message || typeof message !== "object") return;

    if (message.type === "RESULT") {
      const pending = this.pending.get(message.requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(message.requestId);
      pending.resolve({ taskIds: message.taskIds, total: message.total });
      return;
    }

    if (message.type === "ERROR") {
      const error = new WorkerRequestError(message.message);
      if (message.requestId !== undefined) {
        const pending = this.pending.get(message.requestId);
        if (pending) {
          clearTimeout(pending.timer);
          this.pending.delete(message.requestId);
          pending.reject(error);
        }
      } else {
        this.failAll(error);
      }
    }
  }

  private failAll(error: Error): void {
    this.onError?.(error.message);
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      this.pending.delete(id);
      pending.reject(error);
    }
  }
}
