import { describe, expect, it } from "vitest";
import { processTasks, type TaskQuery } from "../src/workers/processTasks";
import type { FilterAST, Task } from "../src/types/workspace";

const BASE = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;

function makeTask(index: number, overrides: Partial<Task> = {}): Task {
  const number = index + 1;
  return {
    id: `t-${number}`,
    title: number % 10 === 0 ? `Worker search task ${number}` : `Task ${number}`,
    description: "",
    status: (["todo", "in-progress", "review", "done"] as const)[
      index % 4
    ],
    priority: (["low", "medium", "high", "urgent"] as const)[index % 4],
    assigneeId: index % 7 === 0 ? null : `u-${index % 5}`,
    dueDate:
      index % 6 === 0 ? null : new Date(BASE + (index % 90) * DAY).toISOString(),
    tags: [],
    createdAt: new Date(BASE + index * 3_600_000).toISOString(),
    updatedAt: new Date(BASE + index * 7_200_000).toISOString(),
    ...overrides,
  };
}

function dataset(count = 1000): Task[] {
  return Array.from({ length: count }, (_, index) => makeTask(index));
}

function run(tasks: readonly Task[], query: Partial<TaskQuery>) {
  return processTasks(tasks, {
    search: query.search ?? "",
    filter: query.filter ?? null,
    sort: query.sort ?? null,
  });
}

describe("worker task processing", () => {
  it("searches task descriptions as well as titles", () => {
    const tasks = [
      makeTask(0, {
        title: "Project task",
        description: "Database migration",
      }),
    ];

    const result = run(tasks, { search: "migration" });

    expect(result.total).toBe(1);
    expect(result.taskIds).toEqual(["t-1"]);
  });
  it("searches by title only", () => {
    const tasks = dataset();
    const result = run(tasks, { search: "worker search" });

    expect(result.total).toBe(100);
    expect(result.taskIds.every((id) => id.startsWith("t-"))).toBe(true);
    expect(result.taskIds).toContain("t-10");
    expect(result.taskIds).not.toContain("t-11");
  });

  it("filters by status, priority, assignee and due date", () => {
    const tasks = dataset();

    const status = run(tasks, {
      filter: {
        type: "condition",
        field: "status",
        operator: "equals",
        value: "review",
      },
    });
    expect(status.total).toBe(250);

    const priority = run(tasks, {
      filter: {
        type: "condition",
        field: "priority",
        operator: "equals",
        value: "urgent",
      },
    });
    expect(priority.total).toBe(250);

    const assignee = run(tasks, {
      filter: {
        type: "condition",
        field: "assigneeId",
        operator: "equals",
        value: "u-2",
      },
    });
    expect(assignee.total).toBeGreaterThan(0);
    expect(
      assignee.taskIds.every((id) => {
        const index = Number(id.slice(2)) - 1;
        return index % 7 !== 0 && index % 5 === 2;
      }),
    ).toBe(true);

    const due = run(tasks, {
      filter: {
        type: "condition",
        field: "dueDate",
        operator: "less-than",
        value: "2026-02-01",
      },
    });
    expect(due.total).toBeGreaterThan(0);
    expect(due.total).toBeLessThan(1000);
  });

  it("combines search, filter and sort", () => {
    const tasks = dataset();
    const filter: FilterAST = {
      type: "group",
      operator: "AND",
      conditions: [
        {
          type: "condition",
          field: "status",
          operator: "equals",
          value: "todo",
        },
        {
          type: "condition",
          field: "assigneeId",
          operator: "not-equals",
          value: "",
        },
      ],
    };

    const result = run(tasks, {
      search: "Task",
      filter,
      sort: { field: "title", direction: "asc" },
    });

    expect(result.total).toBeGreaterThan(0);
    const titles = result.taskIds.map((id) => tasks[Number(id.slice(2)) - 1]!);
    for (const task of titles) {
      expect(task.title.toLowerCase()).toContain("task");
      expect(task.status).toBe("todo");
      expect(task.assigneeId).not.toBeNull();
    }
    const sorted = [...titles].sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { numeric: true }),
    );
    expect(titles.map((task) => task.id)).toEqual(
      sorted.map((task) => task.id),
    );
  });

  it("sorts priority by rank in both directions", () => {
    const tasks = dataset(40);
    const rank = { low: 0, medium: 1, high: 2, urgent: 3 };

    const ascending = run(tasks, {
      sort: { field: "priority", direction: "asc" },
    }).taskIds.map((id) => rank[tasks[Number(id.slice(2)) - 1]!.priority]);

    const descending = run(tasks, {
      sort: { field: "priority", direction: "desc" },
    }).taskIds.map((id) => rank[tasks[Number(id.slice(2)) - 1]!.priority]);

    expect(ascending).toEqual([...ascending].sort((a, b) => a - b));
    expect(descending).toEqual([...descending].sort((a, b) => b - a));
  });

  it("sorts dates and keeps missing due dates last", () => {
    const tasks = dataset(200);

    const ascending = run(tasks, {
      sort: { field: "dueDate", direction: "asc" },
    }).taskIds.map((id) => tasks[Number(id.slice(2)) - 1]!.dueDate);

    const descending = run(tasks, {
      sort: { field: "dueDate", direction: "desc" },
    }).taskIds.map((id) => tasks[Number(id.slice(2)) - 1]!.dueDate);

    for (const list of [ascending, descending]) {
      const firstNull = list.indexOf(null);
      expect(firstNull).toBeGreaterThan(-1);
      expect(list.slice(firstNull).every((value) => value === null)).toBe(true);
    }

    const present = ascending.filter((value): value is string => value !== null);
    expect(present).toEqual([...present].sort());
  });

  it("sorts updated date descending", () => {
    const tasks = dataset(100);
    const result = run(tasks, {
      sort: { field: "updatedAt", direction: "desc" },
    });
    const times = result.taskIds.map((id) =>
      Date.parse(tasks[Number(id.slice(2)) - 1]!.updatedAt),
    );
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("supports OR filter groups", () => {
    const tasks = dataset(100);
    const filter: FilterAST = {
      type: "group",
      operator: "OR",
      conditions: [
        { type: "condition", field: "status", operator: "equals", value: "done" },
        {
          type: "condition",
          field: "priority",
          operator: "equals",
          value: "high",
        },
      ],
    };

    const result = run(tasks, { filter });
    expect(result.total).toBe(50);
  });

  it("does not mutate the input task array or task objects", () => {
    const tasks = dataset(100);
    const before = JSON.stringify(tasks);

    run(tasks, {
      search: "worker",
      filter: {
        type: "condition",
        field: "status",
        operator: "equals",
        value: "todo",
      },
      sort: { field: "title", direction: "desc" },
    });

    expect(JSON.stringify(tasks)).toBe(before);
  });
});
