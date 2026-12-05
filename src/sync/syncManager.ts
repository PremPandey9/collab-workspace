
import type { Task } from "../types/workspace";
import type { WorkspaceStore } from "../store/workspaceStore";
import type { MockRemoteServer } from "./mockRemote";

export interface SyncConflict {
  taskId: string;
  local: Task | null;
  remote: Task | null;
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

export class SyncManager {
  private syncInFlight: Promise<SyncOutcome> | null = null;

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

  get isSyncing(): boolean {
    return this.syncInFlight !== null;
  }

  markBaseline(tasks: readonly Task[]): void {
    if (this.isSyncing) return;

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
    return this.conflicts.map((conflict) => ({
      ...conflict,
      local: conflict.local
        ? cloneTask(conflict.local)
        : null,
      remote: conflict.remote
        ? cloneTask(conflict.remote)
        : null,
    }));
  }

  getPendingIds(): string[] {
    return this.pendingList();
  }

  private pendingList(): string[] {
    return [...new Set([
      ...this.pending,
      ...this.pendingDeletes,
    ])].sort();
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

  sync(): Promise<SyncOutcome> {
    if (this.syncInFlight) {
      return this.syncInFlight;
    }

    const operation = Promise.resolve().then(
      () => this.performSync(),
    );

    this.syncInFlight = operation;

    void operation.then(
      () => {
        if (this.syncInFlight === operation) {
          this.syncInFlight = null;
        }
      },
      () => {
        if (this.syncInFlight === operation) {
          this.syncInFlight = null;
        }
      },
    );

    return operation;
  }

  private async performSync(): Promise<SyncOutcome> {
    const ids = [...this.pending].filter(
      (id) => this.store.getTask(id) !== null,
    );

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

    const submitted = new Map<string, Task>();
    const expectedVersions = new Map<string, string | null>();

    for (const id of ids) {
      const task = this.store.getTask(id);
      if (!task) continue;

      submitted.set(id, task);
      expectedVersions.set(
        id,
        this.lastSynced.get(id)?.updatedAt ?? null,
      );
    }

    for (const id of deletes) {
      expectedVersions.set(
        id,
        this.lastSynced.get(id)?.updatedAt ?? null,
      );
    }

    const changes = [...submitted.values()];

    try {
      const result = await this.remote.push(
        changes,
        deletes,
        expectedVersions,
      );

      if (result.conflicts.length > 0) {
        this.conflicts = result.conflicts.map((item) => ({
          taskId: item.taskId,
          local: this.store.getTask(item.taskId),
          remote: item.remote,
        }));

        this.store.setSyncState({
          status: "conflict",
          pendingTaskIds: this.pendingList(),
          lastSyncedAt: this.store.getState().sync.lastSyncedAt,
          error: null,
        });

        return {
          status: "conflict",
          conflicts: this.getConflicts(),
        };
      }

      for (const applied of result.applied) {
        this.lastSynced.set(applied.id, cloneTask(applied));

        const submittedTask = submitted.get(applied.id);

        if (this.store.getTask(applied.id) === submittedTask) {
          this.pending.delete(applied.id);
        }
      }

      for (const id of result.deleted) {
        this.lastSynced.delete(id);

        if (!this.store.getTask(id)) {
          this.pending.delete(id);
          this.pendingDeletes.delete(id);
        }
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
    if (this.isSyncing) return this.getConflicts();

    const conflict = this.conflicts.find(
      (item) => item.taskId === taskId,
    );

    if (!conflict) return this.getConflicts();

    const selected = choice === "local"
      ? conflict.local
      : conflict.remote;

    if (choice === "local") {
      if (selected) {
        this.remote.forceWrite(selected);
        this.lastSynced.set(taskId, cloneTask(selected));
      } else {
        this.remote.forceDelete(taskId);
        this.lastSynced.delete(taskId);
      }
    } else {
      this.suppressTracking = true;

      try {
        if (selected) {
          this.store.applySyncedTask(cloneTask(selected));
          this.lastSynced.set(taskId, cloneTask(selected));
        } else {
          this.store.applySyncedDelete(taskId);
          this.lastSynced.delete(taskId);
        }
      } finally {
        this.suppressTracking = false;
      }
    }

    this.pending.delete(taskId);
    this.pendingDeletes.delete(taskId);

    this.conflicts = this.conflicts.filter(
      (item) => item.taskId !== taskId,
    );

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

  rollback(): boolean {
    if (this.isSyncing) return false;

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

        if (base) {
          this.store.applySyncedTask(cloneTask(base));
        }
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

    return true;
  }
}
