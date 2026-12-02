import { describe, expect, it } from "vitest";
import { WorkspaceError } from "../src/store/commands";
import { TASK_STATUSES, type WorkspaceState } from "../src/store/types";
import { WorkspaceStore } from "../src/store/workspaceStore";
import type { Task } from "../src/types/workspace";

const STAMP = "2026-01-01T00:00:00.000Z";

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    description: "",
    status: "todo",
    priority: "medium",
    assigneeId: null,
    dueDate: null,
    tags: [],
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

/*
 * The core invariant: every id in an order array exists exactly once
 * in tasksById, and its status matches the array it lives in.
 */
function assertConsistent(state: WorkspaceState): void {
  const seen = new Set<string>();

  for (const status of TASK_STATUSES) {
    for (const id of state.orderByStatus[status]) {
      expect(seen.has(id)).toBe(false);
      seen.add(id);
      expect(state.tasksById[id]?.status).toBe(status);
    }
  }

  expect(Object.keys(state.tasksById).sort()).toEqual([...seen].sort());
}

describe("create", () => {
  it("adds a task with defaults to the store", () => {
    const store = new WorkspaceStore();
    const task = store.createTask({ title: "Write the RFC" });

    expect(task.status).toBe("todo");
    expect(task.priority).toBe("medium");
    expect(task.assigneeId).toBeNull();
    expect(store.getTask(task.id)?.title).toBe("Write the RFC");
    expect(store.getState().orderByStatus.todo).toEqual([task.id]);
    expect(store.getTaskCount()).toBe(1);
    expect(store.canUndo).toBe(true);
    assertConsistent(store.getState());
  });

  it("rejects a duplicate id without corrupting state", () => {
    const store = new WorkspaceStore([makeTask("fixed")]); 
    const before = store.getState();

    expect(() => store.createTask({ id: "fixed", title: "Copy" })).toThrow(
      WorkspaceError,
    );

    expect(store.getState()).toBe(before);
    expect(store.getTaskCount()).toBe(1);
    assertConsistent(store.getState());
  });

  it("rejects a blank title", () => {
    const store = new WorkspaceStore();
    expect(() => store.createTask({ title: "   " })).toThrow(WorkspaceError);
    expect(store.getTaskCount()).toBe(0);
  });
});

describe("update", () => {
  it("changes task fields and updates the timestamp", () => {
    const store = new WorkspaceStore([makeTask("a")]);
    store.updateTask("a", { title: "Renamed", priority: "urgent" });

    const task = store.getTask("a");
    expect(task?.title).toBe("Renamed");
    expect(task?.priority).toBe("urgent");
    expect(task?.updatedAt).not.toBe(STAMP);
    assertConsistent(store.getState());
  });

  it("moves the task between status order arrays", () => {
    const store = new WorkspaceStore([makeTask("a")]);
    store.updateTask("a", { status: "review" });

    expect(store.getState().orderByStatus.todo).toEqual([]);
    expect(store.getState().orderByStatus.review).toEqual(["a"]);
    assertConsistent(store.getState());
  });

  it("undo restores the exact previous task and position", () => {
    const store = new WorkspaceStore([
      makeTask("a"),
      makeTask("b"),
      makeTask("c"),
    ]);

    store.updateTask("b", { title: "Changed", status: "done" });
    expect(store.getState().orderByStatus.todo).toEqual(["a", "c"]);

    expect(store.undo()).toBe(true);
    expect(store.getTask("b")).toEqual(makeTask("b"));
    expect(store.getState().orderByStatus.todo).toEqual(["a", "b", "c"]);
    expect(store.getState().orderByStatus.done).toEqual([]);
    assertConsistent(store.getState());
  });

  it("rejects an unknown task id", () => {
    const store = new WorkspaceStore();
    expect(() => store.updateTask("missing", { title: "x" })).toThrow(
      WorkspaceError,
    );
    expect(store.historySize).toBe(0);
  });
});

describe("move", () => {
  it("moves across statuses and restores the source on undo", () => {
    const store = new WorkspaceStore([
      makeTask("a"),
      makeTask("b"),
      makeTask("c"),
      makeTask("d", { status: "done" }),
    ]);

    store.moveTask("b", "done", 1);

    expect(store.getState().orderByStatus.todo).toEqual(["a", "c"]);
    expect(store.getState().orderByStatus.done).toEqual(["d", "b"]);
    expect(store.getTask("b")?.status).toBe("done");
    assertConsistent(store.getState());

    store.undo();

    expect(store.getState().orderByStatus.todo).toEqual(["a", "b", "c"]);
    expect(store.getState().orderByStatus.done).toEqual(["d"]);
    expect(store.getTask("b")?.status).toBe("todo");
    expect(store.getTask("b")?.updatedAt).toBe(STAMP);
    assertConsistent(store.getState());
  });

  it("reorders inside the same status and restores it on undo", () => {
    const store = new WorkspaceStore([
      makeTask("a"),
      makeTask("b"),
      makeTask("c"),
    ]);

    store.moveTask("a", "todo", 2);
    expect(store.getState().orderByStatus.todo).toEqual(["b", "c", "a"]);

    store.undo();
    expect(store.getState().orderByStatus.todo).toEqual(["a", "b", "c"]);
    assertConsistent(store.getState());
  });

  it("rejects an out-of-range position without corrupting state", () => {
    const store = new WorkspaceStore([makeTask("a")]);
    const before = store.getState();

    expect(() => store.moveTask("a", "todo", 99)).toThrow(WorkspaceError);
    expect(() => store.moveTask("a", "todo", -1)).toThrow(WorkspaceError);

    expect(store.getState()).toBe(before);
    assertConsistent(store.getState());
  });

  it("rejects an invalid status at runtime", () => {
    const store = new WorkspaceStore([makeTask("a")]);
    expect(() =>
      store.dispatch({
        type: "MOVE_TASK",
        taskId: "a",
        status: "archived" as unknown as Task["status"],
        position: 0,
      }),
    ).toThrow(WorkspaceError);
  });
});

describe("assign and delete", () => {
  it("assigns and unassigns a task", () => {
    const store = new WorkspaceStore([makeTask("a")]);
    store.assignTask("a", "user-1");
    expect(store.getTask("a")?.assigneeId).toBe("user-1");

    store.assignTask("a", null);
    expect(store.getTask("a")?.assigneeId).toBeNull();

    store.undo();
    store.undo();
    expect(store.getTask("a")?.assigneeId).toBeNull();
  });

  it("deletes a task and restores it at the same index", () => {
    const store = new WorkspaceStore([
      makeTask("a"),
      makeTask("b"),
      makeTask("c"),
    ]);

    store.deleteTask("b");
    expect(store.getTask("b")).toBeNull();
    expect(store.getState().orderByStatus.todo).toEqual(["a", "c"]);
    assertConsistent(store.getState());

    store.undo();
    expect(store.getState().orderByStatus.todo).toEqual(["a", "b", "c"]);
    expect(store.getTask("b")).toEqual(makeTask("b"));
    assertConsistent(store.getState());
  });

  it("rejects deleting a missing task", () => {
    const store = new WorkspaceStore();
    expect(() => store.deleteTask("missing")).toThrow(WorkspaceError);
  });
});

describe("undo and redo", () => {
  it("undoes multiple operations in reverse order", () => {
    const store = new WorkspaceStore();
    const task = store.createTask({ title: "First" });

    store.updateTask(task.id, { title: "Second" });
    store.assignTask(task.id, "user-1");
    store.moveTask(task.id, "in-progress", 0);

    expect(store.historySize).toBe(4);
    expect(store.getTask(task.id)?.status).toBe("in-progress");

    store.undo();
    store.undo();
    store.undo();
    store.undo();

    expect(store.getTask(task.id)).toBeNull();
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(true);
    assertConsistent(store.getState());
  });

  it("redo reapplies an undone operation", () => {
    const store = new WorkspaceStore([makeTask("a")]);
    store.updateTask("a", { title: "Redone" });

    store.undo();
    expect(store.getTask("a")?.title).toBe("Task a");
    expect(store.canRedo).toBe(true);

    store.redo();
    expect(store.getTask("a")?.title).toBe("Redone");
    expect(store.canRedo).toBe(false);
  });

  it("clears redo history after a new command", () => {
    const store = new WorkspaceStore([makeTask("a")]);
    store.updateTask("a", { title: "One" });
    store.undo();

    expect(store.canRedo).toBe(true);
    store.updateTask("a", { title: "Two" });

    expect(store.canRedo).toBe(false);
    expect(store.getTask("a")?.title).toBe("Two");
  });

  it("keeps only the latest 50 operations", () => {
    const store = new WorkspaceStore();

    for (let i = 0; i < 60; i += 1) {
      store.createTask({ title: `Task ${i}` });
    }

    expect(store.historySize).toBe(50);
    expect(store.getTaskCount()).toBe(60);

    for (let i = 0; i < 50; i += 1) {
      expect(store.undo()).toBe(true);
    }

    expect(store.canUndo).toBe(false);
    expect(store.getTaskCount()).toBe(10);
    expect(store.undo()).toBe(false);

    for (let i = 0; i < 50; i += 1) {
      expect(store.redo()).toBe(true);
    }

    expect(store.getTaskCount()).toBe(60);
    expect(store.canRedo).toBe(false);
    assertConsistent(store.getState());
  });

  it("supports a custom history limit", () => {
    const store = new WorkspaceStore([], { historyLimit: 3 });
    for (let i = 0; i < 5; i += 1) {
      store.createTask({ title: `Task ${i}` });
    }

    expect(store.historySize).toBe(3);
    store.undo();
    store.undo();
    store.undo();
    expect(store.getTaskCount()).toBe(2);
    expect(store.canUndo).toBe(false);
  });

  it("rejects an invalid history limit", () => {
    expect(() => new WorkspaceStore([], { historyLimit: 0 })).toThrow(
      WorkspaceError,
    );
    expect(() => new WorkspaceStore([], { historyLimit: 1.5 })).toThrow(
      WorkspaceError,
    );
  });

  it("does not record view and filter changes in history", () => {
    const store = new WorkspaceStore();

    store.setView("kanban");
    store.setFilters({
      type: "condition",
      field: "status",
      operator: "equals",
      value: "todo",
    });

    expect(store.getState().view).toBe("kanban");
    expect(store.canUndo).toBe(false);
    expect(store.historySize).toBe(0);
  });
});

describe("store observers", () => {
  it("notifies subscribers on successful changes only", () => {
    const store = new WorkspaceStore();
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });

    store.createTask({ title: "Observed" });
    expect(calls).toBe(1);

    expect(() => store.deleteTask("missing")).toThrow(WorkspaceError);
    expect(calls).toBe(1);

    unsubscribe();
    store.createTask({ title: "After unsubscribe" });
    expect(calls).toBe(1);
  });
});
