import type { Task, TaskStatus } from "../types/workspace";
import { TASK_STATUSES, type WorkspaceState } from "./types";

/*
 * A command is the Command Pattern:
 * - execute() applies the change and returns the next state
 * - undo() reverses exactly that change
 *
 * Commands are pure: they never mutate the state they receive.
 */
export interface Command {
  readonly label: string;
  execute(state: WorkspaceState): WorkspaceState;
  undo(state: WorkspaceState): WorkspaceState;
}

export class WorkspaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceError";
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function requireTask(state: WorkspaceState, taskId: string): Task {
  const task = state.tasksById[taskId];
  if (!task) {
    throw new WorkspaceError(`Task "${taskId}" does not exist.`);
  }
  return task;
}

function orderSnapshot(
  state: WorkspaceState,
): Record<TaskStatus, string[]> {
  return {
    todo: [...state.orderByStatus.todo],
    "in-progress": [...state.orderByStatus["in-progress"]],
    review: [...state.orderByStatus.review],
    done: [...state.orderByStatus.done],
  };
}

function removeFromAllOrders(
  order: Record<TaskStatus, string[]>,
  taskId: string,
): void {
  for (const status of TASK_STATUSES) {
    order[status] = order[status].filter((id) => id !== taskId);
  }
}

export type TaskChanges = Partial<
  Omit<Task, "id" | "createdAt" | "updatedAt">
>;

function sanitizeChanges(changes: TaskChanges): TaskChanges {
  const clean: TaskChanges = {};
  if (changes.title !== undefined) clean.title = changes.title;
  if (changes.description !== undefined) clean.description = changes.description;
  if (changes.status !== undefined) clean.status = changes.status;
  if (changes.priority !== undefined) clean.priority = changes.priority;
  if (changes.assigneeId !== undefined) clean.assigneeId = changes.assigneeId;
  if (changes.dueDate !== undefined) clean.dueDate = changes.dueDate;
  if (changes.tags !== undefined) clean.tags = [...changes.tags];
  return clean;
}

export class CreateTaskCommand implements Command {
  readonly label: string;
  private readonly task: Task;

  constructor(task: Task) {
    this.task = task;
    this.label = `Create "${task.title}"`;
  }

  execute(state: WorkspaceState): WorkspaceState {
    if (state.tasksById[this.task.id]) {
      throw new WorkspaceError(`Task "${this.task.id}" already exists.`);
    }

    const order = orderSnapshot(state);
    order[this.task.status].push(this.task.id);

    return {
      ...state,
      tasksById: {
        ...state.tasksById,
        [this.task.id]: { ...this.task, tags: [...this.task.tags] },
      },
      orderByStatus: order,
    };
  }

  undo(state: WorkspaceState): WorkspaceState {
    const tasksById = { ...state.tasksById };
    delete tasksById[this.task.id];

    const order = orderSnapshot(state);
    removeFromAllOrders(order, this.task.id);

    return { ...state, tasksById, orderByStatus: order };
  }
}

export class UpdateTaskCommand implements Command {
  readonly label: string;
  private readonly changes: TaskChanges;
  private readonly previous: Task;
  private readonly previousIndex: number;

  constructor(previous: Task, changes: TaskChanges, previousIndex: number) {
    this.previous = previous;
    this.previousIndex = previousIndex;
    this.changes = sanitizeChanges(changes);

    if (Object.keys(this.changes).length === 0) {
      throw new WorkspaceError(
        "Update command requires at least one valid change.",
      );
    }
    if (
      this.changes.title !== undefined &&
      this.changes.title.trim().length === 0
    ) {
      throw new WorkspaceError("Task title cannot be empty.");
    }

    this.label = `Update "${previous.title}"`;
  }

  execute(state: WorkspaceState): WorkspaceState {
    const current = requireTask(state, this.previous.id);
    const status = this.changes.status ?? current.status;

    const updated: Task = {
      ...current,
      ...this.changes,
      status,
      updatedAt: nowIso(),
    };

    const order = orderSnapshot(state);

    if (status !== current.status) {
      order[current.status] = order[current.status].filter(
        (id) => id !== current.id,
      );
      order[status].push(updated.id);
    }

    return {
      ...state,
      tasksById: { ...state.tasksById, [updated.id]: updated },
      orderByStatus: order,
    };
  }

  undo(state: WorkspaceState): WorkspaceState {
    const order = orderSnapshot(state);
    removeFromAllOrders(order, this.previous.id);

    const target = order[this.previous.status];
    const index = Math.max(0, Math.min(this.previousIndex, target.length));
    target.splice(index, 0, this.previous.id);

    return {
      ...state,
      tasksById: { ...state.tasksById, [this.previous.id]: this.previous },
      orderByStatus: order,
    };
  }
}

export class AssignTaskCommand implements Command {
  readonly label: string;
  private readonly previous: Task;
  private readonly assigneeId: string | null;

  constructor(previous: Task, assigneeId: string | null) {
    this.previous = previous;
    this.assigneeId = assigneeId;
    this.label = `Assign "${previous.title}"`;
  }

  execute(state: WorkspaceState): WorkspaceState {
    const current = requireTask(state, this.previous.id);
    const updated: Task = {
      ...current,
      assigneeId: this.assigneeId,
      updatedAt: nowIso(),
    };

    return {
      ...state,
      tasksById: { ...state.tasksById, [updated.id]: updated },
    };
  }

  undo(state: WorkspaceState): WorkspaceState {
    const current = requireTask(state, this.previous.id);
    const restored: Task = {
      ...current,
      assigneeId: this.previous.assigneeId,
      updatedAt: this.previous.updatedAt,
    };

    return {
      ...state,
      tasksById: { ...state.tasksById, [restored.id]: restored },
    };
  }
}

export class DeleteTaskCommand implements Command {
  readonly label: string;
  private readonly task: Task;
  private readonly index: number;

  constructor(task: Task, index: number) {
    this.task = task;
    this.index = index;
    this.label = `Delete "${task.title}"`;
  }

  execute(state: WorkspaceState): WorkspaceState {
    requireTask(state, this.task.id);

    const tasksById = { ...state.tasksById };
    delete tasksById[this.task.id];

    const order = orderSnapshot(state);
    removeFromAllOrders(order, this.task.id);

    return { ...state, tasksById, orderByStatus: order };
  }

  undo(state: WorkspaceState): WorkspaceState {
    if (state.tasksById[this.task.id]) {
      throw new WorkspaceError(
        `Cannot restore task "${this.task.id}": it already exists.`,
      );
    }

    const order = orderSnapshot(state);
    const target = order[this.task.status];
    const index = Math.max(0, Math.min(this.index, target.length));
    target.splice(index, 0, this.task.id);

    return {
      ...state,
      tasksById: { ...state.tasksById, [this.task.id]: this.task },
      orderByStatus: order,
    };
  }
}

export class MoveTaskCommand implements Command {
  readonly label: string;
  private readonly previous: Task;
  private readonly fromIndex: number;
  private readonly toStatus: TaskStatus;
  private readonly toIndex: number;

  constructor(
    previous: Task,
    fromIndex: number,
    toStatus: TaskStatus,
    toIndex: number,
  ) {
    this.previous = previous;
    this.fromIndex = fromIndex;
    this.toStatus = toStatus;
    this.toIndex = toIndex;
    if (!Number.isInteger(toIndex) || toIndex < 0) {
      throw new WorkspaceError(
        `Invalid move position "${toIndex}": expected a non-negative integer.`,
      );
    }
    this.label = `Move "${previous.title}" to ${toStatus}`;
  }

  execute(state: WorkspaceState): WorkspaceState {
    const current = requireTask(state, this.previous.id);

    if (current.status !== this.previous.status) {
      throw new WorkspaceError(
        `Task "${current.id}" is no longer in "${this.previous.status}".`,
      );
    }

    const order = orderSnapshot(state);
    const source = order[this.previous.status];
    const found = source.indexOf(current.id);

    if (found === -1 || found !== this.fromIndex) {
      throw new WorkspaceError(
        `Task "${current.id}" is not at position ${this.fromIndex}.`,
      );
    }

    source.splice(found, 1);

    const destination =
      this.previous.status === this.toStatus ? source : order[this.toStatus];

    if (this.toIndex > destination.length) {
      throw new WorkspaceError(
        `Invalid move position ${this.toIndex}: must be between 0 and ${destination.length}.`,
      );
    }

    destination.splice(this.toIndex, 0, current.id);

    const updated: Task = {
      ...current,
      status: this.toStatus,
      updatedAt: nowIso(),
    };

    return {
      ...state,
      tasksById: { ...state.tasksById, [updated.id]: updated },
      orderByStatus: order,
    };
  }

  undo(state: WorkspaceState): WorkspaceState {
    const current = requireTask(state, this.previous.id);

    if (current.status !== this.toStatus) {
      throw new WorkspaceError(
        `Task "${current.id}" is no longer in "${this.toStatus}".`,
      );
    }

    const order = orderSnapshot(state);
    const destination = order[this.toStatus];
    const found = destination.indexOf(current.id);

    if (found === -1) {
      throw new WorkspaceError(
        `Task "${current.id}" is missing from "${this.toStatus}".`,
      );
    }

    destination.splice(found, 1);

    const source =
      this.toStatus === this.previous.status
        ? destination
        : order[this.previous.status];

    if (this.fromIndex > source.length) {
      throw new WorkspaceError(
        `Cannot restore position ${this.fromIndex} in "${this.previous.status}".`,
      );
    }

    source.splice(this.fromIndex, 0, current.id);

    const restored: Task = {
      ...current,
      status: this.previous.status,
      updatedAt: this.previous.updatedAt,
    };

    return {
      ...state,
      tasksById: { ...state.tasksById, [restored.id]: restored },
      orderByStatus: order,
    };
  }
}
