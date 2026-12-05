// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../frontend/src/App";
import KanbanBoard from "../frontend/src/components/KanbanBoard";
import {
  PersistenceCoordinator,
  type TaskWriter,
} from "../src/persistence/persistenceCoordinator";
import { WorkspaceProvider } from "../src/store/context";
import { WorkspaceStore } from "../src/store/workspaceStore";
import type { FilterAST, Task, TaskStatus } from "../src/types/workspace";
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
      const idx = Number(indexAttr);
      return makeRect(idx * 112, 100, 0, 240);
    }
    return makeRect(0, 600, 0, 300);
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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

function getCard(title: string): HTMLElement {
  const heading = screen.getByText(title);
  const card = heading.closest<HTMLElement>("[data-task-id]");
  if (!card) throw new Error(`Card for "${title}" not found.`);
  return card;
}

describe("KanbanBoard drag-and-drop", () => {
  it("treats a normal click or <=5px movement as a click, not a drag", () => {
    const onMoveTask = vi.fn();
    const tasks = [
      makeTask("t1", "Task One", "todo"),
      makeTask("t2", "Task Two", "todo"),
    ];

    render(
      <KanbanBoard
        tasks={tasks}
        onMoveTask={onMoveTask}
        onCreateTask={vi.fn()}
      />,
    );

    const card = getCard("Task One");
    document.elementFromPoint = vi.fn(() => card);

    // Zero-movement click
    fireEvent.pointerDown(card, { button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(card, { button: 0, pointerId: 1, clientX: 50, clientY: 50 });

    // Exactly 5px movement (3, 4 -> hypot === 5)
    fireEvent.pointerDown(card, { button: 0, pointerId: 2, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(card, { pointerId: 2, clientX: 53, clientY: 54 });
    expect(card.classList.contains("dragging")).toBe(false);
    expect(screen.queryByTestId("kanban-drop-indicator")).toBeNull();
    fireEvent.pointerUp(card, { button: 0, pointerId: 2, clientX: 53, clientY: 54 });

    expect(onMoveTask).not.toHaveBeenCalled();
  });

  it("shows a drop indicator and moves cards between columns at the drop position", () => {
    const onMoveTask = vi.fn();
    const tasks = [
      makeTask("t1", "Todo One", "todo"),
      makeTask("t2", "Progress One", "in-progress"),
      makeTask("t3", "Progress Two", "in-progress"),
    ];

    render(
      <KanbanBoard
        tasks={tasks}
        onMoveTask={onMoveTask}
        onCreateTask={vi.fn()}
      />,
    );

    const sourceCard = getCard("Todo One");
    const targetCard = getCard("Progress Two");

    // Position pointer in the upper half of Progress Two (index 1, top=112, mid=162 -> y=120)
    document.elementFromPoint = vi.fn(() => targetCard);

    fireEvent.pointerDown(sourceCard, {
      button: 0,
      pointerId: 1,
      clientX: 20,
      clientY: 20,
    });
    fireEvent.pointerMove(sourceCard, {
      pointerId: 1,
      clientX: 260,
      clientY: 120,
    });

    expect(sourceCard.classList.contains("dragging")).toBe(true);
    const indicator = screen.getByTestId("kanban-drop-indicator");
    expect(indicator.dataset.dropPosition).toBe("before");

    fireEvent.pointerUp(sourceCard, {
      button: 0,
      pointerId: 1,
      clientX: 260,
      clientY: 120,
    });

    expect(onMoveTask).toHaveBeenCalledTimes(1);
    expect(onMoveTask).toHaveBeenCalledWith("t1", "in-progress", 1);
    expect(screen.queryByTestId("kanban-drop-indicator")).toBeNull();
  });

  it("shows an empty-column drop indicator when dragging into an empty column", () => {
    const onMoveTask = vi.fn();
    const tasks = [makeTask("t1", "Todo One", "todo")];

    render(
      <KanbanBoard
        tasks={tasks}
        onMoveTask={onMoveTask}
        onCreateTask={vi.fn()}
      />,
    );

    const sourceCard = getCard("Todo One");
    const reviewColumn = screen.getByRole("region", { name: "Review" });

    document.elementFromPoint = vi.fn(() => reviewColumn);

    fireEvent.pointerDown(sourceCard, {
      button: 0,
      pointerId: 1,
      clientX: 20,
      clientY: 20,
    });
    fireEvent.pointerMove(sourceCard, {
      pointerId: 1,
      clientX: 500,
      clientY: 100,
    });

    const indicator = screen.getByTestId("kanban-drop-indicator");
    expect(indicator.dataset.dropPosition).toBe("empty");

    fireEvent.pointerUp(sourceCard, {
      button: 0,
      pointerId: 1,
      clientX: 500,
      clientY: 100,
    });

    expect(onMoveTask).toHaveBeenCalledWith("t1", "review", 0);
  });

  it("does not trigger a move when drag is cancelled or dropped in a no-op slot", () => {
    const onMoveTask = vi.fn();
    const tasks = [
      makeTask("t1", "Task One", "todo"),
      makeTask("t2", "Task Two", "todo"),
    ];

    render(
      <KanbanBoard
        tasks={tasks}
        onMoveTask={onMoveTask}
        onCreateTask={vi.fn()}
      />,
    );

    const cardOne = getCard("Task One");
    const cardTwo = getCard("Task Two");

    // Drag > 5px then cancel
    document.elementFromPoint = vi.fn(() => cardTwo);
    fireEvent.pointerDown(cardOne, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(cardOne, { pointerId: 1, clientX: 10, clientY: 180 });
    expect(screen.getByTestId("kanban-drop-indicator")).toBeTruthy();

    fireEvent.pointerCancel(cardOne, { pointerId: 1 });
    expect(screen.queryByTestId("kanban-drop-indicator")).toBeNull();
    expect(cardOne.classList.contains("dragging")).toBe(false);

    // Drag onto upper half of cardTwo (raw index 1 === sourceIndex + 1 -> no-op)
    fireEvent.pointerDown(cardOne, { button: 0, pointerId: 2, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(cardOne, { pointerId: 2, clientX: 10, clientY: 120 });
    expect(screen.queryByTestId("kanban-drop-indicator")).toBeNull();
    fireEvent.pointerUp(cardOne, { button: 0, pointerId: 2, clientX: 10, clientY: 120 });

    expect(onMoveTask).not.toHaveBeenCalled();
  });

  it("supports keyboard repositioning and skips no-op keyboard drops", () => {
    const onMoveTask = vi.fn();
    const tasks = [
      makeTask("t1", "Alpha", "todo"),
      makeTask("t2", "Beta", "todo"),
      makeTask("t3", "Gamma", "todo"),
    ];

    render(
      <KanbanBoard
        tasks={tasks}
        onMoveTask={onMoveTask}
        onCreateTask={vi.fn()}
      />,
    );

    const alphaCard = getCard("Alpha");

    // Pick up and drop without moving -> no-op
    fireEvent.keyDown(alphaCard, { key: " " });
    fireEvent.keyDown(alphaCard, { key: " " });
    expect(onMoveTask).not.toHaveBeenCalled();

    // Pick up Alpha (index 0), ArrowDown past Beta -> slot 2, drop
    fireEvent.keyDown(alphaCard, { key: " " });
    fireEvent.keyDown(alphaCard, { key: "ArrowDown" });
    expect(screen.getByTestId("kanban-drop-indicator")).toBeTruthy();
    fireEvent.keyDown(alphaCard, { key: "Enter" });

    expect(onMoveTask).toHaveBeenCalledTimes(1);
    expect(onMoveTask).toHaveBeenCalledWith("t1", "todo", 2);
  });
});

describe("App + WorkspaceStore + PersistenceCoordinator Kanban integration", () => {
  it("repositions cards within the same column and between columns without spurious click writes", async () => {
    vi.useFakeTimers();

    const store = new WorkspaceStore([
      makeTask("t1", "First", "todo"),
      makeTask("t2", "Second", "todo"),
      makeTask("t3", "Third", "todo"),
      makeTask("t4", "Existing Progress", "in-progress"),
    ]);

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

    // 1. Normal click on First must not move, bump updatedAt, add history, or write to IndexedDB
    const firstCard = getCard("First");
    document.elementFromPoint = vi.fn(() => firstCard);
    fireEvent.pointerDown(firstCard, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
    fireEvent.pointerUp(firstCard, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });

    await vi.advanceTimersByTimeAsync(100);
    expect(store.getTask("t1")?.updatedAt).toBe(STAMP);
    expect(store.historySize).toBe(0);
    expect(writer.putMany).not.toHaveBeenCalled();
    expect(store.getState().orderByStatus.todo).toEqual(["t1", "t2", "t3"]);

    // 2. Cancelled drag must not create Undo entry or IndexedDB write
    const thirdCard = getCard("Third");
    document.elementFromPoint = vi.fn(() => thirdCard);
    fireEvent.pointerDown(firstCard, { button: 0, pointerId: 2, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(firstCard, { pointerId: 2, clientX: 20, clientY: 290 });
    fireEvent.pointerCancel(firstCard, { pointerId: 2 });

    await vi.advanceTimersByTimeAsync(100);
    expect(store.historySize).toBe(0);
    expect(writer.putMany).not.toHaveBeenCalled();

    // 3. Reposition First below Third within same column ("todo")
    // Third is at index 2 (top=224, height=100, mid=274). Drop at y=300 -> after Third (slot 3).
    fireEvent.pointerDown(getCard("First"), { button: 0, pointerId: 3, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(getCard("First"), { pointerId: 3, clientX: 20, clientY: 300 });
    fireEvent.pointerUp(getCard("First"), { button: 0, pointerId: 3, clientX: 20, clientY: 300 });

    expect(store.getState().orderByStatus.todo).toEqual(["t2", "t3", "t1"]);
    expect(store.historySize).toBe(1);

    // Verify DOM card order in Todo column matches orderByStatus
    const todoRegion = screen.getByRole("region", { name: "To Do" });
    const renderedTodoIds = Array.from(
      todoRegion.querySelectorAll<HTMLElement>("[data-task-id]"),
    ).map((el) => el.dataset.taskId);
    expect(renderedTodoIds).toEqual(["t2", "t3", "t1"]);

    // 4. Move Third (now index 1 in "todo") to index 0 (before "Existing Progress") in "in-progress"
    const progressCard = getCard("Existing Progress");
    document.elementFromPoint = vi.fn(() => progressCard);
    fireEvent.pointerDown(getCard("Third"), { button: 0, pointerId: 4, clientX: 20, clientY: 140 });
    fireEvent.pointerMove(getCard("Third"), { pointerId: 4, clientX: 300, clientY: 20 });
    fireEvent.pointerUp(getCard("Third"), { button: 0, pointerId: 4, clientX: 300, clientY: 20 });

    expect(store.getState().orderByStatus.todo).toEqual(["t2", "t1"]);
    expect(store.getState().orderByStatus["in-progress"]).toEqual(["t3", "t4"]);
    expect(store.historySize).toBe(2);

    // 5. Switch to Table View (Data Grid) and verify Kanban move is synchronized
    fireEvent.click(screen.getByRole("button", { name: "Table View" }));
    await vi.advanceTimersByTimeAsync(200);
    const gridRows = screen.getAllByTestId("data-grid-row");
    const thirdRow = gridRows.find((row) => row.textContent?.includes("Third"));
    expect(thirdRow?.textContent).toContain("In progress");

    // Switch back to Board View
    fireEvent.click(screen.getByRole("button", { name: "Board View" }));

    // 6. Undo restores exact previous position
    store.undo();
    expect(store.getState().orderByStatus.todo).toEqual(["t2", "t3", "t1"]);
    expect(store.getState().orderByStatus["in-progress"]).toEqual(["t4"]);

    await vi.advanceTimersByTimeAsync(100);
    expect(writer.putMany).toHaveBeenCalled();

    persistence.stop();
  });

  it("maps filtered positions accurately for same-column reordering while preserving hidden task order", async () => {
    vi.useFakeTimers();

    const store = new WorkspaceStore([
      makeTask("t1", "Visible One", "todo", { priority: "high" }),
      makeTask("h1", "Hidden One", "todo", { priority: "low" }),
      makeTask("t2", "Visible Two", "todo", { priority: "high" }),
      makeTask("h2", "Hidden Two", "todo", { priority: "low" }),
      makeTask("t3", "Visible Three", "todo", { priority: "high" }),
      makeTask("h3", "Hidden Three", "todo", { priority: "low" }),
    ]);

    const highOnlyFilter: FilterAST = {
      type: "condition",
      field: "priority",
      operator: "equals",
      value: "high",
    };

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

    act(() => {
      store.setFilters(highOnlyFilter);
    });

    expect(screen.queryByText("Hidden One")).toBeNull();
    expect(screen.getByText("Visible One")).toBeTruthy();

    // Drag Visible One onto upper half of Visible Two (visible slot 1 === sourceIndex + 1 -> no-op)
    const v1 = getCard("Visible One");
    const v2 = getCard("Visible Two");
    document.elementFromPoint = vi.fn(() => v2);
    fireEvent.pointerDown(v1, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(v1, { pointerId: 1, clientX: 20, clientY: 120 });
    fireEvent.pointerUp(v1, { button: 0, pointerId: 1, clientX: 20, clientY: 120 });

    await vi.advanceTimersByTimeAsync(100);
    expect(store.getState().orderByStatus.todo).toEqual([
      "t1",
      "h1",
      "t2",
      "h2",
      "t3",
      "h3",
    ]);
    expect(store.getTask("t1")?.updatedAt).toBe(STAMP);
    expect(store.historySize).toBe(0);
    expect(writer.putMany).not.toHaveBeenCalled();

    // Drag Visible One after Visible Three (index 2, top=224, mid=274 -> y=300, visible slot 3)
    const v3 = getCard("Visible Three");
    document.elementFromPoint = vi.fn(() => v3);
    fireEvent.pointerDown(getCard("Visible One"), {
      button: 0,
      pointerId: 2,
      clientX: 20,
      clientY: 20,
    });
    fireEvent.pointerMove(getCard("Visible One"), {
      pointerId: 2,
      clientX: 20,
      clientY: 300,
    });
    fireEvent.pointerUp(getCard("Visible One"), {
      button: 0,
      pointerId: 2,
      clientX: 20,
      clientY: 300,
    });

    expect(store.getState().orderByStatus.todo).toEqual([
      "h1",
      "t2",
      "h2",
      "t3",
      "t1",
      "h3",
    ]);
    expect(store.historySize).toBe(1);

    // Drag Visible Three (now visible index 1) before Visible Two (visible index 0, top=0, mid=50 -> y=20)
    document.elementFromPoint = vi.fn(() => getCard("Visible Two"));
    fireEvent.pointerDown(getCard("Visible Three"), {
      button: 0,
      pointerId: 3,
      clientX: 20,
      clientY: 140,
    });
    fireEvent.pointerMove(getCard("Visible Three"), {
      pointerId: 3,
      clientX: 20,
      clientY: 20,
    });
    fireEvent.pointerUp(getCard("Visible Three"), {
      button: 0,
      pointerId: 3,
      clientX: 20,
      clientY: 20,
    });

    expect(store.getState().orderByStatus.todo).toEqual([
      "h1",
      "t3",
      "t2",
      "h2",
      "t1",
      "h3",
    ]);
    expect(store.historySize).toBe(2);

    // Undo and redo preserve exact hidden and visible order
    act(() => {
      store.undo();
    });
    expect(store.getState().orderByStatus.todo).toEqual([
      "h1",
      "t2",
      "h2",
      "t3",
      "t1",
      "h3",
    ]);

    act(() => {
      store.redo();
    });
    expect(store.getState().orderByStatus.todo).toEqual([
      "h1",
      "t3",
      "t2",
      "h2",
      "t1",
      "h3",
    ]);

    await vi.advanceTimersByTimeAsync(100);
    expect(writer.putMany).toHaveBeenCalled();

    persistence.stop();
  });

  it("maps filtered positions accurately for cross-column moves while preserving hidden task order", async () => {
    vi.useFakeTimers();

    const store = new WorkspaceStore([
      makeTask("t1", "Todo High 1", "todo", { priority: "high" }),
      makeTask("th1", "Todo Hidden", "todo", { priority: "low" }),
      makeTask("t2", "Todo High 2", "todo", { priority: "high" }),
      makeTask("ph0", "Prog Hidden 0", "in-progress", { priority: "low" }),
      makeTask("p1", "Prog High 1", "in-progress", { priority: "high" }),
      makeTask("ph1", "Prog Hidden 1", "in-progress", { priority: "low" }),
      makeTask("p2", "Prog High 2", "in-progress", { priority: "high" }),
      makeTask("ph2", "Prog Hidden 2", "in-progress", { priority: "low" }),
    ]);

    const highOnlyFilter: FilterAST = {
      type: "condition",
      field: "priority",
      operator: "equals",
      value: "high",
    };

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

    act(() => {
      store.setFilters(highOnlyFilter);
    });

    // Move Todo High 1 between Prog High 1 and Prog High 2 (upper half of Prog High 2, visible index 1 -> y=120)
    const p2 = getCard("Prog High 2");
    document.elementFromPoint = vi.fn(() => p2);
    fireEvent.pointerDown(getCard("Todo High 1"), {
      button: 0,
      pointerId: 1,
      clientX: 20,
      clientY: 20,
    });
    fireEvent.pointerMove(getCard("Todo High 1"), {
      pointerId: 1,
      clientX: 300,
      clientY: 120,
    });
    fireEvent.pointerUp(getCard("Todo High 1"), {
      button: 0,
      pointerId: 1,
      clientX: 300,
      clientY: 120,
    });

    expect(store.getState().orderByStatus.todo).toEqual(["th1", "t2"]);
    expect(store.getState().orderByStatus["in-progress"]).toEqual([
      "ph0",
      "p1",
      "ph1",
      "t1",
      "p2",
      "ph2",
    ]);

    // Move Todo High 2 after Prog High 2 (now visible index 2, top=224, mid=274 -> y=300)
    document.elementFromPoint = vi.fn(() => getCard("Prog High 2"));
    fireEvent.pointerDown(getCard("Todo High 2"), {
      button: 0,
      pointerId: 2,
      clientX: 20,
      clientY: 20,
    });
    fireEvent.pointerMove(getCard("Todo High 2"), {
      pointerId: 2,
      clientX: 300,
      clientY: 300,
    });
    fireEvent.pointerUp(getCard("Todo High 2"), {
      button: 0,
      pointerId: 2,
      clientX: 300,
      clientY: 300,
    });

    expect(store.getState().orderByStatus.todo).toEqual(["th1"]);
    expect(store.getState().orderByStatus["in-progress"]).toEqual([
      "ph0",
      "p1",
      "ph1",
      "t1",
      "p2",
      "t2",
      "ph2",
    ]);

    // Undo restores previous cross-column state and hidden ordering
    act(() => {
      store.undo();
    });
    expect(store.getState().orderByStatus.todo).toEqual(["th1", "t2"]);
    expect(store.getState().orderByStatus["in-progress"]).toEqual([
      "ph0",
      "p1",
      "ph1",
      "t1",
      "p2",
      "ph2",
    ]);

    await vi.advanceTimersByTimeAsync(100);
    expect(writer.putMany).toHaveBeenCalled();

    persistence.stop();
  });
});
