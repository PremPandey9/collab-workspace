import type { Task } from "../types/workspace";
import type { WorkspaceStore } from "../store/workspaceStore";
import type { MockRemoteServer } from "./mockRemote";

export interface SyncConflict {
  taskId: string;
  local: Task;
  remote: Task;
}

export type SyncOutcome =
  | { status: "synced"; applied: number }
  | { status: "failed"; error: string }
  | { status: "conflict"; conflicts: SyncConflict[] }
  | { status: "idle" };

function cloneTask(task: Task): Task {
  return { ...task, tags: [...task.tags] };
}

function nowIso(): string {
  return new Date().toISOString();
}

/*
 * Orchestrates local pending changes against the mock remote.
 *
 * - pending updates/deletes are derived from store commits
 * - remote edits since the last baseline become conflicts
 * - failure keeps pending work so retry() is just sync() again
 * - rollback restores the last synced baseline locally
 * - sync writes never enter undo history
 */
export class SyncManager {
  private readonly store: WorkspaceStore;
  private readonly remote: MockRemoteServer;
  private readonly now: () => string;

  private lastSynced = new Map<string, Task>();
  private lastSeen = new Map<string, Task>();
  private pending = new Set<string>();
  private pendingDeletes = new Set<string>();
  private conflicts: SyncConflict[] = [];
  private unsubscribe: (() => void) | null = null;
  private suppressTracking = false;

  constructor(
    store: WorkspaceStore,
    remote: MockRemoteServer,
    now: () => string = nowIso,
  ) {
    this.store = store;
    this.remote = remote;
    this.now = now;
  }

  markBaseline(tasks: readonly Task[]): void {
    this.lastSynced = new Map();
    for (const task of tasks) {
      this.lastSynced.set(task.id, cloneTask(task));
    }
    this.lastSeen = new Map(
      Object.entries(this.store.getState().tasksById),
    );
    this.pending.clear();
    this.pendingDeletes.clear();
    this.conflicts = [];
    this.store.setSyncState({
      status: "synced",
      pendingTaskIds: [],
      lastSyncedAt: this.now(),
      error: null,
    });
  }

  trackChanges(): void {
    if (this.unsubscribe) return;
    this.lastSeen = new Map(
      Object.entries(this.store.getState().tasksById),
    );
    this.unsubscribe = this.store.subscribe(() => this.handleCommit());
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  getConflicts(): SyncConflict[] {
    return this.conflicts.map((conflict) => ({ ...conflict }));
  }

  getPendingIds(): string[] {
    return this.pendingList();
  }

  private pendingList(): string[] {
    return [...new Set([...this.pending, ...this.pendingDeletes])].sort();
  }

  private handleCommit(): void {
    const current = this.store.getState().tasksById;
    let changed = false;

    for (const [id, task] of Object.entries(current)) {
      if (this.lastSeen.get(id) !== task) {
        changed = true;
        if (!this.suppressTracking) {
          this.pending.add(id);
          this.pendingDeletes.delete(id);
        }
      }
    }

    for (const id of this.lastSeen.keys()) {
      if (!current[id]) {
        changed = true;
        if (!this.suppressTracking) {
          this.pendingDeletes.add(id);
          this.pending.delete(id);
        }
      }
    }

    this.lastSeen = new Map(Object.entries(current));
    if (!changed || this.suppressTracking) return;

    this.store.patchSyncState({
      status: this.conflicts.length > 0 ? "conflict" : "pending",
      pendingTaskIds: this.pendingList(),
      error: null,
    });
  }

  async sync(): Promise<SyncOutcome> {
    const ids = [...this.pending].filter((id) => this.store.getTask(id));
    const deletes = [...this.pendingDeletes];

    if (ids.length === 0 && deletes.length === 0) {
      this.conflicts = [];
      this.store.setSyncState({
        status: "synced",
        pendingTaskIds: [],
        lastSyncedAt: this.now(),
        error: null,
      });
      return { status: "synced", applied: 0 };
    }

    this.store.patchSyncState({
      status: "pending",
      pendingTaskIds: this.pendingList(),
      error: null,
    });

    const conflicts: SyncConflict[] = [];
    const submitted = new Map<string, Task>();

    for (const id of ids) {
      const local = this.store.getTask(id);
      if (!local) continue;
      submitted.set(id, local);

      const remote = this.remote.getTask(id);
      const base = this.lastSynced.get(id);

      if (remote && (!base || remote.updatedAt !== base.updatedAt)) {
        conflicts.push({ taskId: id, local, remote });
      }
    }

    if (conflicts.length > 0) {
      this.conflicts = conflicts;
      this.store.setSyncState({
        status: "conflict",
        pendingTaskIds: this.pendingList(),
        lastSyncedAt: this.store.getState().sync.lastSyncedAt,
        error: null,
      });
      return { status: "conflict", conflicts };
    }

    const changes = ids
      .map((id) => this.store.getTask(id))
      .filter((task): task is Task => Boolean(task));

    try {
      const result = await this.remote.push(changes, deletes);

      for (const applied of result.applied) {
        this.lastSynced.set(applied.id, cloneTask(applied));
        if (this.store.getTask(applied.id) === submitted.get(applied.id)) {
          this.pending.delete(applied.id);
        }
      }

      for (const id of result.deleted) {
        if (!this.store.getTask(id)) this.pendingDeletes.delete(id);
      }

      return this.finishSync(result.applied.length);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Synchronization failed unexpectedly.";
      this.store.setSyncState({
        status: "failed",
        pendingTaskIds: this.pendingList(),
        lastSyncedAt: this.store.getState().sync.lastSyncedAt,
        error: message,
      });
      return { status: "failed", error: message };
    }
  }

  private finishSync(applied: number): SyncOutcome {
    const pendingIds = this.pendingList();
    this.store.setSyncState({
      status: pendingIds.length > 0 ? "pending" : "synced",
      pendingTaskIds: pendingIds,
      lastSyncedAt: this.now(),
      error: null,
    });
    return { status: "synced", applied };
  }

  resolveConflict(
    taskId: string,
    choice: "local" | "remote",
  ): SyncConflict[] {
    const conflict = this.conflicts.find((item) => item.taskId === taskId);
    if (!conflict) return this.getConflicts();

    if (choice === "remote") {
      this.suppressTracking = true;
      try {
        this.store.applySyncedTask(conflict.remote);
      } finally {
        this.suppressTracking = false;
      }
      this.lastSynced.set(taskId, cloneTask(conflict.remote));
    } else {
      this.remote.forceWrite(conflict.local);
      this.lastSynced.set(taskId, cloneTask(conflict.local));
    }

    this.pending.delete(taskId);
    this.pendingDeletes.delete(taskId);
    this.conflicts = this.conflicts.filter((item) => item.taskId !== taskId);
    this.lastSeen = new Map(
      Object.entries(this.store.getState().tasksById),
    );

    const pendingIds = this.pendingList();

    if (this.conflicts.length > 0) {
      this.store.setSyncState({
        status: "conflict",
        pendingTaskIds: pendingIds,
        lastSyncedAt: this.store.getState().sync.lastSyncedAt,
        error: null,
      });
    } else if (pendingIds.length > 0) {
      this.store.setSyncState({
        status: "pending",
        pendingTaskIds: pendingIds,
        lastSyncedAt: this.store.getState().sync.lastSyncedAt,
        error: null,
      });
    } else {
      this.store.setSyncState({
        status: "synced",
        pendingTaskIds: [],
        lastSyncedAt: this.now(),
        error: null,
      });
    }

    return this.getConflicts();
  }

  rollback(): void {
    this.suppressTracking = true;
    try {
      for (const id of this.pending) {
        const base = this.lastSynced.get(id);
        if (base) {
          this.store.applySyncedTask(cloneTask(base));
        } else {
          this.store.applySyncedDelete(id);
        }
      }

      for (const id of this.pendingDeletes) {
        const base = this.lastSynced.get(id);
        if (base) this.store.applySyncedTask(cloneTask(base));
      }
    } finally {
      this.suppressTracking = false;
    }

    this.pending.clear();
    this.pendingDeletes.clear();
    this.conflicts = [];
    this.lastSeen = new Map(
      Object.entries(this.store.getState().tasksById),
    );

    this.store.setSyncState({
      status: "idle",
      pendingTaskIds: [],
      lastSyncedAt: this.store.getState().sync.lastSyncedAt,
      error: null,
    });
  }
}
