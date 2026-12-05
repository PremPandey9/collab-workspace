// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../frontend/src/App";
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
let originalElementFromPoint: typeof document.elementFromPoint | undefined;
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

  originalElementFromPoint = document.elementFromPoint;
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
  if (originalElementFromPoint) {
    document.elementFromPoint = originalElementFromPoint;
  }
  HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
});

function renderWorkspace(initialTasks: Task[]) {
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

describe("Undo / Redo UI", () => {
  it("updates button disabled states and tooltips immediately and supports create, edit, move, and delete across views", async () => {
    vi.useFakeTimers();
    const { store, writer, persistence } = renderWorkspace([
      makeTask("t1", "Alpha Task", "todo"),
    ]);

    const undoBtn = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    const redoBtn = screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement;

    expect(undoBtn.disabled).toBe(true);
    expect(redoBtn.disabled).toBe(true);
    expect(undoBtn.title).toContain("Nothing to undo");
    expect(redoBtn.title).toContain("Nothing to redo");

    // 1. Create a task via UI
    fireEvent.click(screen.getByRole("button", { name: "Add Task" }));
    const createDialog = screen.getByRole("dialog");
    fireEvent.change(within(createDialog).getByLabelText("Title *"), {
      target: { value: "Created Task" },
    });
    fireEvent.click(within(createDialog).getByRole("button", { name: "Create Task" }));

    expect(undoBtn.disabled).toBe(false);
    expect(redoBtn.disabled).toBe(true);
    expect(undoBtn.title).toContain('Create "Created Task"');
    expect(store.getTaskCount()).toBe(2);

    // 2. Edit Alpha Task via UI
    fireEvent.click(
      screen.getByText("Alpha Task").closest<HTMLElement>("[data-task-id]")!,
    );
    const editDialog = screen.getByRole("dialog");
    fireEvent.change(within(editDialog).getByLabelText("Title *"), {
      target: { value: "Alpha Edited" },
    });
    fireEvent.click(within(editDialog).getByRole("button", { name: "Save Changes" }));

    expect(undoBtn.title).toContain('Update "Alpha Task"');

    // 3. Move Alpha Edited via Kanban drag-and-drop to "in-progress"
    const inProgressColumn = screen.getByRole("region", { name: "In Progress" });
    document.elementFromPoint = vi.fn(() => inProgressColumn);
    const alphaCard = screen
      .getByText("Alpha Edited")
      .closest<HTMLElement>("[data-task-id]")!;
    fireEvent.pointerDown(alphaCard, {
      button: 0,
      pointerId: 1,
      clientX: 20,
      clientY: 20,
    });
    fireEvent.pointerMove(alphaCard, {
      pointerId: 1,
      clientX: 320,
      clientY: 60,
    });
    fireEvent.pointerUp(alphaCard, {
      pointerId: 1,
      clientX: 320,
      clientY: 60,
    });

    expect(store.getTask("t1")?.status).toBe("in-progress");
    expect(undoBtn.title).toContain('Move "Alpha Edited" to in-progress');

    // 4. Delete Created Task via UI
    fireEvent.click(
      screen.getByText("Created Task").closest<HTMLElement>("[data-task-id]")!,
    );
    const deleteDialog = screen.getByRole("dialog");
    fireEvent.click(within(deleteDialog).getByRole("button", { name: "Delete Task" }));
    fireEvent.click(within(deleteDialog).getByRole("button", { name: "Confirm Delete" }));

    expect(store.getTaskCount()).toBe(1);
    expect(undoBtn.title).toContain('Delete "Created Task"');

    // Undo Delete -> Created Task returns in both Kanban and Grid
    fireEvent.click(undoBtn);
    expect(store.getTaskCount()).toBe(2);
    expect(screen.getByText("Created Task")).toBeTruthy();
    expect(redoBtn.disabled).toBe(false);

    // Switch to Grid view and verify Undo Move + Redo Move syncs both Grid and Kanban
    fireEvent.click(screen.getByRole("button", { name: "Table View" }));
    await vi.advanceTimersByTimeAsync(200);

    fireEvent.click(undoBtn); // Undo Move
    expect(store.getTask("t1")?.status).toBe("todo");
    await vi.advanceTimersByTimeAsync(200);
    const rowAfterUndo = screen
      .getAllByTestId("data-grid-row")
      .find((row) => row.textContent?.includes("Alpha Edited"));
    expect(rowAfterUndo?.textContent).toContain("To do");

    fireEvent.click(redoBtn); // Redo Move
    expect(store.getTask("t1")?.status).toBe("in-progress");
    await vi.advanceTimersByTimeAsync(200);
    const rowAfterRedo = screen
      .getAllByTestId("data-grid-row")
      .find((row) => row.textContent?.includes("Alpha Edited"));
    expect(rowAfterRedo?.textContent).toContain("In progress");

    // Undo remaining operations back to initial state
    fireEvent.click(undoBtn); // Undo Move
    fireEvent.click(undoBtn); // Undo Edit
    fireEvent.click(undoBtn); // Undo Create

    expect(store.getTaskCount()).toBe(1);
    expect(store.getTask("t1")?.title).toBe("Alpha Task");
    expect(undoBtn.disabled).toBe(true);
    expect(redoBtn.disabled).toBe(false);

    await vi.advanceTimersByTimeAsync(100);
    expect(writer.putMany).toHaveBeenCalled();

    persistence.stop();
  });

  it("supports Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl+Y shortcuts and ignores editable targets", () => {
    const { store, persistence } = renderWorkspace([
      makeTask("t1", "Alpha", "todo"),
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Add Task" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Title *"), {
      target: { value: "Beta" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Task" }));
    expect(store.getTaskCount()).toBe(2);

    // Ctrl+Z -> Undo
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(store.getTaskCount()).toBe(1);

    // Ctrl+Shift+Z -> Redo
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(store.getTaskCount()).toBe(2);

    // Cmd+Z -> Undo
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    expect(store.getTaskCount()).toBe(1);

    // Cmd+Shift+Z -> Redo
    fireEvent.keyDown(window, { key: "z", metaKey: true, shiftKey: true });
    expect(store.getTaskCount()).toBe(2);

    // Ctrl+Z -> Undo, then Ctrl+Y -> Redo
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(store.getTaskCount()).toBe(1);
    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(store.getTaskCount()).toBe(2);

    // Shortcuts inside input, textarea, select, and contentEditable must NOT trigger store undo
    const filterInput = screen.getByPlaceholderText("Enter value...");
    fireEvent.keyDown(filterInput, { key: "z", ctrlKey: true });
    expect(store.getTaskCount()).toBe(2);

    const filterSelect = screen.getByLabelText("Filter field");
    fireEvent.keyDown(filterSelect, { key: "z", ctrlKey: true });
    expect(store.getTaskCount()).toBe(2);

    const editableDiv = document.createElement("div");
    editableDiv.setAttribute("contenteditable", "true");
    document.body.appendChild(editableDiv);
    fireEvent.keyDown(editableDiv, { key: "z", ctrlKey: true });
    expect(store.getTaskCount()).toBe(2);
    editableDiv.remove();

    // Shortcuts inside an open modal dialog must NOT trigger store undo behind the modal
    fireEvent.click(screen.getByRole("button", { name: "Add Task" }));
    const openDialog = screen.getByRole("dialog");
    const textarea = within(openDialog).getByLabelText("Description");
    fireEvent.keyDown(textarea, { key: "z", ctrlKey: true });
    expect(store.getTaskCount()).toBe(2);
    fireEvent.keyDown(openDialog, { key: "Escape" });

    persistence.stop();
  });

  it("exposes Undo and Redo in the Command Palette and preserves the 50-step history cap", () => {
    const { store, persistence } = renderWorkspace([
      makeTask("t1", "Alpha", "todo"),
    ]);

    // Open Command Palette when history is empty -> Undo/Redo disabled
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const undoCmdInitial = screen
      .getByText("Undo last action")
      .closest("button") as HTMLButtonElement;
    const redoCmdInitial = screen
      .getByText("Redo last undone action")
      .closest("button") as HTMLButtonElement;
    expect(undoCmdInitial.disabled).toBe(true);
    expect(redoCmdInitial.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // Perform 55 updates to confirm 50-step limit is preserved
    for (let i = 1; i <= 55; i += 1) {
      fireEvent.click(
        screen.getByText(i === 1 ? "Alpha" : `Alpha ${i - 1}`).closest<HTMLElement>("[data-task-id]")!,
      );
      const dialog = screen.getByRole("dialog");
      fireEvent.change(within(dialog).getByLabelText("Title *"), {
        target: { value: `Alpha ${i}` },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));
    }

    expect(store.historySize).toBe(50);

    // Undo via Command Palette
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const undoCmd = screen
      .getByText("Undo last action")
      .closest("button") as HTMLButtonElement;
    expect(undoCmd.disabled).toBe(false);
    fireEvent.click(undoCmd);

    expect(store.getTask("t1")?.title).toBe("Alpha 54");
    expect(store.historySize).toBe(49);
    expect(store.redoSize).toBe(1);

    // Redo via Command Palette
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const redoCmd = screen
      .getByText("Redo last undone action")
      .closest("button") as HTMLButtonElement;
    expect(redoCmd.disabled).toBe(false);
    fireEvent.click(redoCmd);

    expect(store.getTask("t1")?.title).toBe("Alpha 55");
    expect(store.historySize).toBe(50);
    expect(store.redoSize).toBe(0);

    persistence.stop();
  });
});
