// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../frontend/src/App";
import TaskEditorModal from "../frontend/src/components/TaskEditorModal";
import {
  PersistenceCoordinator,
  type TaskWriter,
} from "../src/persistence/persistenceCoordinator";
import { WorkspaceProvider } from "../src/store/context";
import { WorkspaceStore } from "../src/store/workspaceStore";
import type { Task, TaskStatus } from "../src/types/workspace";
import { processTasks, type TaskQuery } from "../src/workers/processTasks";

const STAMP = "2026-01-01T00:00:00.000Z";

function makeTask(
  id: string,
  title: string,
  status: TaskStatus = "todo",
  overrides: Partial<Task> = {},
): Task {
  return {
    id,
    title,
    description: `${title} description`,
    status,
    priority: "medium",
    assigneeId: null,
    dueDate: null,
    tags: [],
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

function makeRect(top: number, height = 100, left = 0, width = 240): DOMRect {
  return {
    x: left,
    y: top,
    top,
    left,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  };
}

class MockResizeObserver {
  private readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element): void {
    this.callback(
      [
        {
          target,
          contentRect: makeRect(0, 600, 0, 300),
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        } as unknown as ResizeObserverEntry,
      ],
      this as unknown as ResizeObserver,
    );
  }
  unobserve(): void {}
  disconnect(): void {}
}

class MockWorker {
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

let originalResizeObserver: typeof ResizeObserver | undefined;
let originalGetBoundingClientRect: () => DOMRect;
let originalWorker: typeof globalThis.Worker | undefined;

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  localStorage.clear();

  originalWorker = globalThis.Worker;
  globalThis.Worker = MockWorker as unknown as typeof Worker;

  originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver =
    MockResizeObserver as unknown as typeof ResizeObserver;

  originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      if ((this as HTMLElement).classList?.contains("task-list")) return 600;
      return 100;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() {
      if ((this as HTMLElement).classList?.contains("task-list")) return 600;
      return 100;
    },
  });
  HTMLElement.prototype.getBoundingClientRect = function () {
    const el = this as HTMLElement;
    if (el.classList?.contains("task-list")) {
      return makeRect(0, 600, 0, 300);
    }
    const indexAttr = el.dataset?.taskIndex;
    if (indexAttr !== undefined) {
      return makeRect(Number(indexAttr) * 112, 100, 0, 240);
    }
    return makeRect(0, 600, 0, 300);
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (originalWorker) {
    globalThis.Worker = originalWorker;
  } else {
    delete (globalThis as { Worker?: typeof Worker }).Worker;
  }
  if (originalResizeObserver) {
    globalThis.ResizeObserver = originalResizeObserver;
  }
  HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
});

function renderApp(initialTasks: Task[]) {
  const store = new WorkspaceStore(initialTasks);
  const writer: TaskWriter = {
    putMany: vi.fn(async () => undefined),
    deleteMany: vi.fn(async () => undefined),
  };
  const persistence = new PersistenceCoordinator(writer, store, {
    debounceMs: 50,
  });
  persistence.start();

  render(
    <WorkspaceProvider store={store}>
      <App />
    </WorkspaceProvider>,
  );

  return { store, writer, persistence };
}

describe("TaskEditorModal unit behavior", () => {
  it("validates required title, focuses title on open, traps Tab, and handles Escape", () => {
    const onClose = vi.fn();
    const onSave = vi.fn();
    const onDelete = vi.fn();

    render(
      <TaskEditorModal
        isOpen={true}
        task={makeTask("t1", "Existing Task", "todo")}
        assignees={[{ id: "u-1", name: "Prem Pandey" }]}
        onClose={onClose}
        onSave={onSave}
        onDelete={onDelete}
      />,
    );

    const dialog = screen.getByRole("dialog");
    const titleInput = screen.getByLabelText("Title *");
    expect(document.activeElement).toBe(titleInput);

    // Clear title and submit -> inline error, modal remains open
    fireEvent.change(titleInput, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(screen.getByRole("alert").textContent).toContain("Task title is required.");
    expect(titleInput.getAttribute("aria-invalid")).toBe("true");
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Tab wraps from last button to first focusable control, Shift+Tab wraps back
    const saveButton = screen.getByRole("button", { name: "Save Changes" });
    const closeButton = screen.getByRole("button", { name: "Close task editor" });
    saveButton.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(closeButton);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(saveButton);

    // Escape closes delete confirmation first, then closes dialog
    fireEvent.click(screen.getByRole("button", { name: "Delete Task" }));
    expect(screen.getByRole("button", { name: "Confirm Delete" })).toBeTruthy();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Confirm Delete" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe("Task Editor integration (create, edit, delete, undo/redo, persistence)", () => {
  it("creates tasks from main Add Task and column Add a task buttons without window.prompt", async () => {
    vi.useFakeTimers();
    const promptSpy = vi.spyOn(window, "prompt");
    const { store, writer, persistence } = renderApp([
      makeTask("t1", "Initial Task", "todo"),
    ]);

    // Main Add Task button
    fireEvent.click(screen.getByRole("button", { name: "Add Task" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Create a new task")).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText("Title *"), {
      target: { value: "Write integration tests" },
    });
    fireEvent.change(within(dialog).getByLabelText("Description"), {
      target: { value: "Cover modal create and edit flows" },
    });
    fireEvent.change(within(dialog).getByLabelText("Priority"), {
      target: { value: "high" },
    });
    fireEvent.change(within(dialog).getByLabelText("Assignee"), {
      target: { value: "u-2" },
    });
    fireEvent.change(within(dialog).getByLabelText("Due date"), {
      target: { value: "2026-06-15" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Task" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.getTaskCount()).toBe(2);
    const created = store
      .getTasks()
      .find((item) => item.title === "Write integration tests");
    expect(created).toBeTruthy();
    expect(created?.description).toBe("Cover modal create and edit flows");
    expect(created?.status).toBe("todo");
    expect(created?.priority).toBe("high");
    expect(created?.assigneeId).toBe("u-2");
    expect(created?.dueDate).toBe("2026-06-15");

    // Column Add a task button in "Review" pre-fills status="review"
    const reviewColumn = screen.getByRole("region", { name: "Review" });
    fireEvent.click(
      within(reviewColumn).getByRole("button", { name: "Add a task" }),
    );
    const reviewDialog = screen.getByRole("dialog");
    expect(
      (within(reviewDialog).getByLabelText("Status") as HTMLSelectElement).value,
    ).toBe("review");

    fireEvent.change(within(reviewDialog).getByLabelText("Title *"), {
      target: { value: "Review PR" },
    });
    fireEvent.click(
      within(reviewDialog).getByRole("button", { name: "Create Task" }),
    );

    expect(store.getTasksByStatus("review").map((t) => t.title)).toContain(
      "Review PR",
    );
    expect(promptSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);
    expect(writer.putMany).toHaveBeenCalled();

    // Undo removes the created task and persists deletion
    act(() => {
      store.undo();
    });
    expect(store.getTasksByStatus("review")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(writer.deleteMany).toHaveBeenCalled();

    persistence.stop();
  });

  it("edits tasks from Kanban card click and Data Grid row click with Undo/Redo and persistence", async () => {
    vi.useFakeTimers();
    const { store, writer, persistence } = renderApp([
      makeTask("t1", "Alpha Task", "todo", {
        description: "Original description",
        priority: "low",
        assigneeId: "u-1",
        dueDate: "2026-04-10",
      }),
    ]);

    // 1. Click Kanban card without changes -> Save Changes does not mutate or write
    const card = screen.getByText("Alpha Task").closest<HTMLElement>("[data-task-id]");
    expect(card).toBeTruthy();
    fireEvent.click(card!);

    let dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));

    await vi.advanceTimersByTimeAsync(100);
    expect(store.historySize).toBe(0);
    expect(store.getTask("t1")?.updatedAt).toBe(STAMP);
    expect(writer.putMany).not.toHaveBeenCalled();

    // 2. Click Kanban card and edit fields
    fireEvent.click(
      screen.getByText("Alpha Task").closest<HTMLElement>("[data-task-id]")!,
    );
    dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Title *"), {
      target: { value: "Alpha Updated" },
    });
    fireEvent.change(within(dialog).getByLabelText("Status"), {
      target: { value: "in-progress" },
    });
    fireEvent.change(within(dialog).getByLabelText("Priority"), {
      target: { value: "urgent" },
    });
    fireEvent.change(within(dialog).getByLabelText("Assignee"), {
      target: { value: "u-3" },
    });
    fireEvent.change(within(dialog).getByLabelText("Due date"), {
      target: { value: "2026-07-01" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));

    const updated = store.getTask("t1");
    expect(updated?.title).toBe("Alpha Updated");
    expect(updated?.status).toBe("in-progress");
    expect(updated?.priority).toBe("urgent");
    expect(updated?.assigneeId).toBe("u-3");
    expect(updated?.dueDate).toBe("2026-07-01");
    expect(store.historySize).toBe(1);

    await vi.advanceTimersByTimeAsync(100);
    expect(writer.putMany).toHaveBeenCalled();

    // 3. Switch to Data Grid (Table View), click row, and edit again
    fireEvent.click(screen.getByRole("button", { name: "Table View" }));
    await vi.advanceTimersByTimeAsync(200);

    const gridRow = screen
      .getAllByTestId("data-grid-row")
      .find((row) => row.textContent?.includes("Alpha Updated"));
    expect(gridRow).toBeTruthy();
    fireEvent.click(gridRow!);

    dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Title *"), {
      target: { value: "Alpha From Grid" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));

    expect(store.getTask("t1")?.title).toBe("Alpha From Grid");
    expect(store.historySize).toBe(2);

    // 4. Undo / Redo restores across both views
    act(() => {
      store.undo();
    });
    expect(store.getTask("t1")?.title).toBe("Alpha Updated");

    act(() => {
      store.undo();
    });
    expect(store.getTask("t1")?.title).toBe("Alpha Task");
    expect(store.getTask("t1")?.status).toBe("todo");

    act(() => {
      store.redo();
    });
    expect(store.getTask("t1")?.title).toBe("Alpha Updated");
    expect(store.getTask("t1")?.status).toBe("in-progress");

    persistence.stop();
  });

  it("deletes a task only after confirmation and supports Undo/Redo + IndexedDB persistence", async () => {
    vi.useFakeTimers();
    const { store, writer, persistence } = renderApp([
      makeTask("t1", "Task To Delete", "todo"),
    ]);

    fireEvent.click(
      screen.getByText("Task To Delete").closest<HTMLElement>("[data-task-id]")!,
    );

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Task" }));

    // Cancel confirmation -> task remains
    expect(within(dialog).getByRole("button", { name: "Confirm Delete" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep task" }));
    expect(store.getTask("t1")).toBeTruthy();

    // Confirm delete -> task removed, persisted, and restorable via Undo
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Task" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm Delete" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.getTask("t1")).toBeNull();
    expect(store.getTaskCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(100);
    expect(writer.deleteMany).toHaveBeenCalledWith(["t1"]);

    act(() => {
      store.undo();
    });
    expect(store.getTask("t1")?.title).toBe("Task To Delete");

    await vi.advanceTimersByTimeAsync(100);
    expect(writer.putMany).toHaveBeenCalled();

    act(() => {
      store.redo();
    });
    expect(store.getTask("t1")).toBeNull();

    persistence.stop();
  });
});
