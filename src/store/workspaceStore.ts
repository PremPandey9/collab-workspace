import type {
  FilterAST,
  SyncState,
  Task,
  TaskPriority,
  TaskStatus,
  ViewMode,
} from "../types/workspace";
import {
  AssignTaskCommand,
  CreateTaskCommand,
  DeleteTaskCommand,
  MoveTaskCommand,
  nowIso,
  requireTask,
  UpdateTaskCommand,
  WorkspaceError,
  type Command,
  type TaskChanges,
} from "./commands";
import { CommandHistory } from "./history";
import type { StoreCommandAction, WorkspaceState } from "./types";
import { isTaskStatus, TASK_STATUSES } from "./types";

const TASK_PRIORITIES: readonly TaskPriority[] = [
  "low",
  "medium",
  "high",
  "urgent",
];

const DEFAULT_HISTORY_LIMIT = 50;

export function emptySyncState(): SyncState {
  return {
    status: "idle",
    pendingTaskIds: [],
    lastSyncedAt: null,
    error: null,
  };
}

function assertTask(task: Task): void {
  if (typeof task.id !== "string" || task.id.trim().length === 0) {
    throw new WorkspaceError("Task id must be a non-empty string.");
  }
  if (typeof task.title !== "string" || task.title.trim().length === 0) {
    throw new WorkspaceError("Task title must be a non-empty string.");
  }
  if (!isTaskStatus(task.status)) {
    throw new WorkspaceError(`Invalid task status "${String(task.status)}".`);
  }
  if (!TASK_PRIORITIES.includes(task.priority)) {
    throw new WorkspaceError(
      `Invalid task priority "${String(task.priority)}".`,
    );
  }
  if (task.assigneeId !== null && typeof task.assigneeId !== "string") {
    throw new WorkspaceError("Task assigneeId must be a string or null.");
  }
  if (task.dueDate !== null && typeof task.dueDate !== "string") {
    throw new WorkspaceError("Task dueDate must be a string or null.");
  }
  if (
    !Array.isArray(task.tags) ||
    !task.tags.every((tag) => typeof tag === "string")
  ) {
    throw new WorkspaceError("Task tags must be an array of strings.");
  }
  if (
    typeof task.createdAt !== "string" ||
    typeof task.updatedAt !== "string"
  ) {
    throw new WorkspaceError("Task timestamps must be ISO strings.");
  }
}

export function createInitialState(
  tasks: readonly Task[] = [],
): WorkspaceState {
  const tasksById: Record<string, Task> = {};
  const orderByStatus: Record<TaskStatus, string[]> = {
    todo: [],
    "in-progress": [],
    review: [],
    done: [],
  };

  for (const task of tasks) {
    assertTask(task);
    if (tasksById[task.id]) {
      throw new WorkspaceError(`Duplicate task id "${task.id}".`);
    }
    tasksById[task.id] = { ...task, tags: [...task.tags] };
    orderByStatus[task.status].push(task.id);
  }

  return {
    tasksById,
    orderByStatus,
    view: "grid",
    filters: null,
    sync: emptySyncState(),
  };
}

export interface NewTaskInput {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string | null;
  dueDate?: string | null;
  tags?: string[];
  id?: string;
}

export interface WorkspaceStoreOptions {
  historyLimit?: number;
}

export class WorkspaceStore {
  private state: WorkspaceState;
  private readonly history: CommandHistory;
  private readonly listeners = new Set<() => void>();

  constructor(
    initialTasks: readonly Task[] = [],
    options: WorkspaceStoreOptions = {},
  ) {
    this.state = createInitialState(initialTasks);
    this.history = new CommandHistory(
      options.historyLimit ?? DEFAULT_HISTORY_LIMIT,
    );
  }

  getState = (): WorkspaceState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  get historySize(): number {
    return this.history.undoSize;
  }

  get redoSize(): number {
    return this.history.redoSize;
  }

  private commit(next: WorkspaceState): void {
    if (next === this.state) return;
    this.state = next;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  private commitCommand(command: Command): void {
    const next = command.execute(this.state);
    this.history.record(command);
    this.commit(next);
  }

  dispatch(action: StoreCommandAction): void {
    switch (action.type) {
      case "CREATE_TASK": {
        this.commitCommand(new CreateTaskCommand(action.task));
        return;
      }
      case "UPDATE_TASK": {
        const task = requireTask(this.state, action.taskId);
        const index = this.state.orderByStatus[task.status].indexOf(task.id);
        this.commitCommand(
          new UpdateTaskCommand(task, action.changes, index),
        );
        return;
      }
      case "DELETE_TASK": {
        const task = requireTask(this.state, action.taskId);
        const index = this.state.orderByStatus[task.status].indexOf(task.id);
        this.commitCommand(new DeleteTaskCommand(task, index));
        return;
      }
      case "MOVE_TASK": {
        if (!isTaskStatus(action.status)) {
          throw new WorkspaceError(
            `Invalid target status "${String(action.status)}".`,
          );
        }
        const task = requireTask(this.state, action.taskId);
        const index = this.state.orderByStatus[task.status].indexOf(task.id);
        this.commitCommand(
          new MoveTaskCommand(task, index, action.status, action.position),
        );
        return;
      }
      case "ASSIGN_TASK": {
        if (
          action.assigneeId !== null &&
          typeof action.assigneeId !== "string"
        ) {
          throw new WorkspaceError(
            "assigneeId must be a string or null.",
          );
        }
        const task = requireTask(this.state, action.taskId);
        this.commitCommand(new AssignTaskCommand(task, action.assigneeId));
        return;
      }
      case "SET_VIEW": {
        this.setView(action.view);
        return;
      }
      case "SET_FILTERS": {
        this.setFilters(action.filters);
        return;
      }
      case "UNDO": {
        this.undo();
        return;
      }
      case "REDO": {
        this.redo();
        return;
      }
      default: {
        throw new WorkspaceError(
          `Unsupported action "${String((action as { type?: unknown }).type)}".`,
        );
      }
    }
  }

  createTask(input: NewTaskInput): Task {
    const timestamp = nowIso();
    const task: Task = {
      id: input.id ?? globalThis.crypto.randomUUID(),
      title: input.title,
      description: input.description ?? "",
      status: input.status ?? "todo",
      priority: input.priority ?? "medium",
      assigneeId: input.assigneeId ?? null,
      dueDate: input.dueDate ?? null,
      tags: input.tags ? [...input.tags] : [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    assertTask(task);
    this.dispatch({ type: "CREATE_TASK", task });
    return task;
  }

  updateTask(taskId: string, changes: TaskChanges): void {
    this.dispatch({ type: "UPDATE_TASK", taskId, changes });
  }

  deleteTask(taskId: string): void {
    this.dispatch({ type: "DELETE_TASK", taskId });
  }

  moveTask(taskId: string, status: TaskStatus, position: number): void {
    this.dispatch({ type: "MOVE_TASK", taskId, status, position });
  }

  assignTask(taskId: string, assigneeId: string | null): void {
    this.dispatch({ type: "ASSIGN_TASK", taskId, assigneeId });
  }

  setView(view: ViewMode): void {
    if (view !== "grid" && view !== "kanban") {
      throw new WorkspaceError(`Invalid view "${String(view)}".`);
    }
    this.commit({ ...this.state, view });
  }

  setFilters(filters: FilterAST | null): void {
    this.commit({ ...this.state, filters });
  }

  /*
   * Sync state is not a user edit, so it never enters undo history.
   */
  setSyncState(next: SyncState): void {
    this.commit({
      ...this.state,
      sync: { ...next, pendingTaskIds: [...next.pendingTaskIds] },
    });
  }

  patchSyncState(patch: Partial<SyncState>): void {
    this.setSyncState({ ...this.state.sync, ...patch });
  }

  /*
   * Used by sync/conflict resolution to apply a server-approved task
   * without creating an undo entry. The SyncManager suppresses its own
   * change tracking around these calls.
   */
  applySyncedTask(task: Task): void {
    assertTask(task);

    const existing = this.state.tasksById[task.id];
    const order: Record<TaskStatus, string[]> = {
      todo: [...this.state.orderByStatus.todo],
      "in-progress": [...this.state.orderByStatus["in-progress"]],
      review: [...this.state.orderByStatus.review],
      done: [...this.state.orderByStatus.done],
    };

    let previousIndex = -1;
    for (const status of TASK_STATUSES) {
      const index = order[status].indexOf(task.id);
      if (index !== -1) {
        previousIndex = index;
        order[status].splice(index, 1);
      }
    }

    const target = order[task.status];
    const insertAt =
      existing && existing.status === task.status && previousIndex >= 0
        ? Math.min(previousIndex, target.length)
        : target.length;
    target.splice(insertAt, 0, task.id);

    this.commit({
      ...this.state,
      tasksById: {
        ...this.state.tasksById,
        [task.id]: { ...task, tags: [...task.tags] },
      },
      orderByStatus: order,
    });
  }

  applySyncedDelete(taskId: string): void {
    if (!this.state.tasksById[taskId]) return;

    const tasksById = { ...this.state.tasksById };
    delete tasksById[taskId];

    const order: Record<TaskStatus, string[]> = {
      todo: this.state.orderByStatus.todo.filter((id) => id !== taskId),
      "in-progress": this.state.orderByStatus["in-progress"].filter(
        (id) => id !== taskId,
      ),
      review: this.state.orderByStatus.review.filter((id) => id !== taskId),
      done: this.state.orderByStatus.done.filter((id) => id !== taskId),
    };

    this.commit({ ...this.state, tasksById, orderByStatus: order });
  }

  undo(): boolean {
    const command = this.history.popUndo();
    if (!command) return false;

    let next: WorkspaceState;
    try {
      next = command.undo(this.state);
    } catch (error) {
      this.history.pushUndo(command);
      throw error;
    }

    this.history.pushRedo(command);
    this.commit(next);
    return true;
  }

  redo(): boolean {
    const command = this.history.popRedo();
    if (!command) return false;

    let next: WorkspaceState;
    try {
      next = command.execute(this.state);
    } catch (error) {
      this.history.pushRedo(command);
      throw error;
    }

    this.history.pushUndo(command);
    this.commit(next);
    return true;
  }

  getTask(taskId: string): Task | null {
    return this.state.tasksById[taskId] ?? null;
  }

  getTasks(): Task[] {
    const tasks: Task[] = [];
    for (const status of TASK_STATUSES) {
      for (const id of this.state.orderByStatus[status]) {
        const task = this.state.tasksById[id];
        if (task) tasks.push(task);
      }
    }
    return tasks;
  }

  getTasksByStatus(status: TaskStatus): Task[] {
    if (!isTaskStatus(status)) {
      throw new WorkspaceError(`Invalid status "${String(status)}".`);
    }
    const tasks: Task[] = [];
    for (const id of this.state.orderByStatus[status]) {
      const task = this.state.tasksById[id];
      if (task) tasks.push(task);
    }
    return tasks;
  }

  getTaskCount(): number {
    return Object.keys(this.state.tasksById).length;
  }

  getHistoryLabels(): string[] {
    return this.history.labels();
  }
}

export function createWorkspaceStore(
  initialTasks: readonly Task[] = [],
  options: WorkspaceStoreOptions = {},
): WorkspaceStore {
  return new WorkspaceStore(initialTasks, options);
}
