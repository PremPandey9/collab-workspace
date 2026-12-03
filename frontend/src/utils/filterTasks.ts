import type {
  Task,
  FilterAST,
  FilterCondition,
} from "../../../src/types/workspace";

// Get a task field as a comparable string
function getFieldValue(
  task: Task,
  field: FilterCondition["field"]
): string {
  return String(task[field] ?? "").toLowerCase().trim();
}

// Check whether one condition matches a task
function matchesCondition(
  task: Task,
  condition: FilterCondition
): boolean {
  const taskValue = getFieldValue(task, condition.field);
  const filterValue = condition.value.toLowerCase().trim();

  switch (condition.operator) {
    case "equals":
      return taskValue === filterValue;

    case "not-equals":
      return taskValue !== filterValue;

    case "contains":
      return taskValue.includes(filterValue);

    case "less-than":
    case "greater-than": {
      if (!taskValue || !filterValue) return false;

      if (condition.field === "dueDate") {
        const taskDate = new Date(taskValue).getTime();
        const filterDate = new Date(filterValue).getTime();

        if (
          Number.isNaN(taskDate) ||
          Number.isNaN(filterDate)
        ) {
          return false;
        }

        return condition.operator === "less-than"
          ? taskDate < filterDate
          : taskDate > filterDate;
      }

      return condition.operator === "less-than"
        ? taskValue < filterValue
        : taskValue > filterValue;
    }

    default:
      return false;
  }
}

// Recursively evaluate conditions and nested groups
export function matchesFilter(
  task: Task,
  filter: FilterAST
): boolean {
  if (filter.type === "condition") {
    return matchesCondition(task, filter);
  }

  if (filter.operator === "AND") {
    return filter.conditions.every((condition) =>
      matchesFilter(task, condition)
    );
  }

  return filter.conditions.some((condition) =>
    matchesFilter(task, condition)
  );
}

// Apply a filter to a task list
export function filterTasks(
  tasks: Task[],
  filter: FilterAST | null
): Task[] {
  if (!filter) {
    return tasks;
  }

  return tasks.filter((task) => matchesFilter(task, filter));
}