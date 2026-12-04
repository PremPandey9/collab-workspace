
import type { Task } from "../types/workspace";

export class SyncNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncNetworkError";
  }
}

export interface MockRemoteOptions {
  latencyMs?: number;
  failureRate?: number;
  random?: () => number;
}

export interface RemotePushConflict {
  taskId: string;
  remote: Task | null;
}

export interface RemotePushResult {
  applied: Task[];
  deleted: string[];
  conflicts: RemotePushConflict[];
}

function cloneTask(task: Task): Task {
  return { ...task, tags: [...task.tags] };
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowIso(): string {
  return new Date().toISOString();
}

export class MockRemoteServer {
  private tasks = new Map<string, Task>();
  private latencyMs: number;
  private failureRate: number;
  private readonly random: () => number;

  constructor(options: MockRemoteOptions = {}) {
    this.latencyMs = options.latencyMs ?? 600;
    this.failureRate = options.failureRate ?? 0;
    this.random = options.random ?? Math.random;
  }

  get failure(): number {
    return this.failureRate;
  }

  setFailureRate(rate: number): void {
    this.failureRate = Math.max(0, Math.min(1, rate));
  }

  setLatency(ms: number): void {
    this.latencyMs = Math.max(0, ms);
  }

  seed(tasks: readonly Task[]): void {
    this.tasks = new Map();
    for (const task of tasks) {
      this.tasks.set(task.id, cloneTask(task));
    }
  }

  getTask(id: string): Task | null {
    const task = this.tasks.get(id);
    return task ? cloneTask(task) : null;
  }

  all(): Task[] {
    return [...this.tasks.values()].map(cloneTask);
  }

  simulateRemoteEdit(
    id: string,
    changes: Partial<Task>,
  ): Task | null {
    const existing = this.tasks.get(id);
    if (!existing) return null;

    const updated: Task = {
      ...existing,
      ...changes,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: nowIso(),
    };

    this.tasks.set(id, updated);
    return cloneTask(updated);
  }

  simulateRemoteDelete(id: string): void {
    this.tasks.delete(id);
  }

  forceWrite(task: Task): void {
    this.tasks.set(task.id, cloneTask(task));
  }

  forceDelete(id: string): void {
    this.tasks.delete(id);
  }

  async push(
    changes: readonly Task[],
    deletedIds: readonly string[],
    expectedVersions: ReadonlyMap<string, string | null>,
  ): Promise<RemotePushResult> {
    await delay(this.latencyMs);

    if (this.random() < this.failureRate) {
      throw new SyncNetworkError(
        "Simulated network failure. No changes were committed remotely.",
      );
    }

    const affectedIds = new Set([
      ...changes.map((task) => task.id),
      ...deletedIds,
    ]);

    const conflicts: RemotePushConflict[] = [];

    for (const id of affectedIds) {
      const expectedVersion = expectedVersions.get(id);
      const currentRemote = this.tasks.get(id) ?? null;
      const actualVersion = currentRemote?.updatedAt ?? null;

      if (expectedVersion !== actualVersion) {
        conflicts.push({
          taskId: id,
          remote: currentRemote ? cloneTask(currentRemote) : null,
        });
      }
    }

    // Reject the complete push if any task changed remotely.
    if (conflicts.length > 0) {
      return {
        applied: [],
        deleted: [],
        conflicts,
      };
    }

    const next = new Map(this.tasks);

    for (const task of changes) {
      next.set(task.id, cloneTask(task));
    }

    for (const id of deletedIds) {
      next.delete(id);
    }

    this.tasks = next;

    return {
      applied: changes.map(cloneTask),
      deleted: [...deletedIds],
      conflicts: [],
    };
  }
}
