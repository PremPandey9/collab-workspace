
import type { Task } from "../types/workspace";
import type { WorkspaceStore } from "../store/workspaceStore";

export interface TaskWriter {
  putMany(tasks: readonly Task[]): Promise<void>;
  deleteMany(ids: readonly string[]): Promise<void>;
}

export interface PersistenceCoordinatorOptions {
  debounceMs?: number;
  onError?: (error: Error) => void;
  onSaved?: (info: { written: number; deleted: number }) => void;
}

/*
 * Watches committed store changes and mirrors them into IndexedDB.
 * Only changed tasks are written, so a 10,000-task workspace does not
 * rewrite the whole database on every keystroke.
 */
export class PersistenceCoordinator {
  private readonly store: WorkspaceStore;
  private readonly writer: TaskWriter;
  private readonly debounceMs: number;
  private readonly onError?: (error: Error) => void;
  private readonly onSaved?: (info: {
    written: number;
    deleted: number;
  }) => void;

  private previous: Map<string, Task>;
  private dirty = new Set<string>();
  private removed = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribe: (() => void) | null = null;
  private flushing: Promise<void> | null = null;

  constructor(
    writer: TaskWriter,
    store: WorkspaceStore,
    options: PersistenceCoordinatorOptions = {},
  ) {
    this.writer = writer;
    this.store = store;
    this.debounceMs = options.debounceMs ?? 300;
    this.onError = options.onError;
    this.onSaved = options.onSaved;
    this.previous = new Map(Object.entries(store.getState().tasksById));
  }

  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.store.subscribe(() => this.captureChanges());
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;

    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  get isRunning(): boolean {
    return this.unsubscribe !== null;
  }

  private captureChanges(): void {
    const current = this.store.getState().tasksById;
    let changed = false;

    for (const [id, task] of Object.entries(current)) {
      if (this.previous.get(id) !== task) {
        this.dirty.add(id);
        this.removed.delete(id);
        changed = true;
      }
    }

    for (const id of this.previous.keys()) {
      if (!current[id]) {
        this.removed.add(id);
        this.dirty.delete(id);
        changed = true;
      }
    }

    this.previous = new Map(Object.entries(current));

    if (changed) {
      this.schedule();
    }
  }

  private schedule(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }

    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.debounceMs);
  }

  async flush(): Promise<void> {
    if (this.flushing) {
      await this.flushing;

      if (
        (this.dirty.size > 0 || this.removed.size > 0) &&
        this.timer === null
      ) {
        this.schedule();
      }

      return;
    }

    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    const putIds = [...this.dirty];
    const deleteIds = [...this.removed];

    if (putIds.length === 0 && deleteIds.length === 0) {
      return;
    }

    const tasksById = this.store.getState().tasksById;

    const puts = putIds
      .map((id) => tasksById[id])
      .filter((task): task is Task => Boolean(task));

    this.dirty.clear();
    this.removed.clear();

    this.flushing = (async () => {
      try {
        await this.writer.putMany(puts);
        await this.writer.deleteMany(deleteIds);

        this.onSaved?.({
          written: puts.length,
          deleted: deleteIds.length,
        });
      } catch (error) {
        for (const id of putIds) {
          this.dirty.add(id);
        }

        for (const id of deleteIds) {
          this.removed.add(id);
        }

        this.onError?.(
          error instanceof Error
            ? error
            : new Error("Failed to persist tasks locally."),
        );
      }
    })();

    try {
      await this.flushing;
    } finally {
      this.flushing = null;
    }
  }
}
