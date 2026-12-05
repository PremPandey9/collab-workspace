import { matchesFilter } from "../filters/evaluateFilter";
import type { FilterAST, Task, TaskPriority } from "../types/workspace";

export type SortField = "title" | "priority" | "dueDate" | "updatedAt";
export type SortDirection = "asc" | "desc";

export interface SortSpec {
  field: SortField;
  direction: SortDirection;
}

export interface TaskQuery {
  search: string;
  filter: FilterAST | null;
  sort: SortSpec | null;
}

export interface TaskQueryResult {
  taskIds: string[];
  total: number;
}

export const PRIORITY_RANK: Readonly<Record<TaskPriority, number>> = {
  low: 0,
  medium: 1,
  high: 2,
  urgent: 3,
};

const COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function compareNullableDates(
  a: string | null,
  b: string | null,
  direction: SortDirection,
): number {
  const aTime = a ? Date.parse(a) : Number.NaN;
  const bTime = b ? Date.parse(b) : Number.NaN;
  const aMissing = Number.isNaN(aTime);
  const bMissing = Number.isNaN(bTime);

  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;

  return direction === "asc" ? aTime - bTime : bTime - aTime;
}

export function compareTasks(
  a: Task,
  b: Task,
  sort: SortSpec,
): number {
  const direction = sort.direction === "asc" ? 1 : -1;

  switch (sort.field) {
    case "title": {
      const result = COLLATOR.compare(a.title, b.title);
      if (result !== 0) return result * direction;
      break;
    }
    case "priority": {
      const result = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (result !== 0) return result * direction;
      break;
    }
    case "dueDate": {
      const result = compareNullableDates(a.dueDate, b.dueDate, sort.direction);
      if (result !== 0) return result;
      break;
    }
    case "updatedAt": {
      const result = compareNullableDates(
        a.updatedAt,
        b.updatedAt,
        sort.direction,
      );
      if (result !== 0) return result;
      break;
    }
  }

  return COLLATOR.compare(a.id, b.id);
}

/*
 * Heavy pure function executed inside the Web Worker.
 * Input array is never mutated: filter() and slice() create new arrays.
 */
export function processTasks(
  tasks: readonly Task[],
  query: TaskQuery,
): TaskQueryResult {
  const term = query.search.trim().toLowerCase();

  const filtered = tasks.filter((task) => {

    if (term !== "") {
      const searchableText =
        `${task.title} ${task.description ?? ""}`.toLowerCase();

      if (!searchableText.includes(term)) return false;
    }

    return matchesFilter(task, query.filter);
  });

  const ordered = query.sort ? [...filtered].sort((a, b) => compareTasks(a, b, query.sort!)) : filtered;

  return {
    taskIds: ordered.map((task) => task.id),
    total: ordered.length,
  };
}
