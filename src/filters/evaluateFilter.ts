import type {
  FilterAST,
  FilterCondition,
  Task,
} from "../types/workspace";

/*
 * Single FilterAST evaluator shared by the worker and the UI.
 * Pure: never mutates the task or the filter.
 */
export function matchesFilter(
  task: Task,
  filter: FilterAST | null,
): boolean {
  if (!filter) return true;
  return matchesNode(task, filter);
}

export function filterTasks(
  tasks: readonly Task[],
  filter: FilterAST | null,
): Task[] {
  if (!filter) return [...tasks];
  return tasks.filter((task) => matchesNode(task, filter));
}

function matchesNode(task: Task, node: FilterAST): boolean {
  if (node.type === "group") {
    if (node.operator === "AND") {
      return node.conditions.every((child) => matchesNode(task, child));
    }
    return node.conditions.some((child) => matchesNode(task, child));
  }
  return matchesCondition(task, node);
}

function fieldValue(task: Task, field: FilterCondition["field"]): string {
  const value = task[field];
  return value === null || value === undefined ? "" : String(value);
}

function normalize(value: string): string {
  return value.toLowerCase().trim();
}

function matchesCondition(task: Task, condition: FilterCondition): boolean {
  const taskValue = fieldValue(task, condition.field);
  const target = condition.value;

  if (
    condition.field === "dueDate" &&
    (condition.operator === "less-than" ||
      condition.operator === "greater-than")
  ) {
    if (taskValue === "" || target.trim() === "") return false;
    const taskTime = Date.parse(taskValue);
    const targetTime = Date.parse(target);
    if (Number.isNaN(taskTime) || Number.isNaN(targetTime)) return false;
    return condition.operator === "less-than"
      ? taskTime < targetTime
      : taskTime > targetTime;
  }

  const left = normalize(taskValue);
  const right = normalize(target);

  switch (condition.operator) {
    case "equals":
      return left === right;
    case "not-equals":
      return left !== right;
    case "contains":
      return left.includes(right);
    case "less-than":
      return left !== "" && left < right;
    case "greater-than":
      return left !== "" && left > right;
    default:
      return false;
  }
}
