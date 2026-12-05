// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import TaskWorkspaceGrid from "../src/components/TaskWorkspaceGrid";
import { WorkspaceStore } from "../src/store/workspaceStore";
import type { Task } from "../src/types/workspace";
import {
  processTasks,
  type TaskQuery,
} from "../src/workers/processTasks";
import type { WorkerLike } from "../src/workers/taskProcessorClient";

afterEach(cleanup);

const STAMP = "2026-01-01T00:00:00.000Z";

function makeTask(id: string, title: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title,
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

class ProcessingWorker implements WorkerLike {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;

  private tasks: Task[] = [];

  postMessage(message: unknown): void {
    const typed = message as
      | { type: "SET_TASKS"; tasks: Task[] }
      | { type: "QUERY"; requestId: number; query: TaskQuery };

    if (typed.type === "SET_TASKS") {
      this.tasks = typed.tasks;
      return;
    }

    if (typed.type === "QUERY") {
      const result = processTasks(this.tasks, typed.query);
      queueMicrotask(() => {
        this.onmessage?.({
          data: { type: "RESULT", requestId: typed.requestId, ...result },
        } as MessageEvent);
      });
    }
  }

  terminate(): void {}
}

describe("TaskWorkspaceGrid", () => {
  it("filters, searches and sorts through the worker client", async () => {
    const store = new WorkspaceStore([
      makeTask("a", "Alpha"),
      makeTask("b", "Beta"),
      makeTask("c", "Gamma", { status: "in-progress" }),
    ]);

    render(
      <TaskWorkspaceGrid
        store={store}
        height={400}
        workerFactory={() => new ProcessingWorker()}
        initialQuery={{
          status: "todo",
          sortField: "title",
          sortDirection: "asc",
        }}
      />,
    );

    await screen.findByText("Alpha");
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("2 matching"));
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.queryByText("Gamma")).toBeNull();

    fireEvent.change(screen.getByLabelText("Search tasks by title or description"), {
      target: { value: "Beta" },
    });

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("1 matching"),
    );
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("re-queries when the store changes", async () => {
    const store = new WorkspaceStore([makeTask("a", "Alpha")]);

    render(
      <TaskWorkspaceGrid
        store={store}
        height={400}
        workerFactory={() => new ProcessingWorker()}
      />,
    );

    await screen.findByText("Alpha");

    store.updateTask("a", { title: "Alpha renamed" });

    await screen.findByText("Alpha renamed");
  });
});
