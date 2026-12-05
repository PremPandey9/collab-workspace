import type {
  FilterAST,
  SyncState,
  Task,
  TaskStatus,
  ViewMode,
} from "../types/workspace";

/*
 * The whole workspace lives in one immutable state object.
 *
 * tasksById is normalized: every task is stored once, keyed by id.
 * orderByStatus holds the display order for each column/group.
 * This is the "single source of truth" both the grid and Kanban read.
 */
export interface WorkspaceState {
  readonly tasksById: Readonly<Record<string, Task>>;
  readonly orderByStatus: Readonly<Record<TaskStatus, readonly string[]>>;
  readonly view: ViewMode;
  readonly filters: FilterAST | null;
  readonly sync: SyncState;
}

export const TASK_STATUSES: readonly TaskStatus[] = [
  "todo",
  "in-progress",
  "review",
  "done",
];

export function isTaskStatus(value: unknown): value is TaskStatus {
  return (
    value === "todo" ||
    value === "in-progress" ||
    value === "review" ||
    value === "done"
  );
}
