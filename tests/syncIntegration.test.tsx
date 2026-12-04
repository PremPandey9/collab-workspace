// @vitest-environment jsdom
import { StrictMode } from "react";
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
import {
  PersistenceCoordinator,
  type TaskWriter,
} from "../src/persistence/persistenceCoordinator";
import { WorkspaceProvider } from "../src/store/context";
import { WorkspaceStore } from "../src/store/workspaceStore";
import { MockRemoteServer } from "../src/sync/mockRemote";
import { SyncManager } from "../src/sync/syncManager";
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

function setupIntegratedWorkspace(
  initialTasks: Task[],
  remoteOptions: { latencyMs?: number; failureRate?: number } = {},
  retryBaseDelayMs = 100,
) {
  const store = new WorkspaceStore(initialTasks);
  const writer: TaskWriter = {
    putMany: vi.fn(async () => undefined),
    deleteMany: vi.fn(async () => undefined),
  };
  const persistence = new PersistenceCoordinator(writer, store, {
    debounceMs: 40,
  });
  persistence.start();

  const remote = new MockRemoteServer({
    latencyMs: remoteOptions.latencyMs ?? 0,
    failureRate: remoteOptions.failureRate ?? 0,
    random: () => 0,
  });
  remote.seed(initialTasks);

  const manager = new SyncManager(store, remote);
  manager.markBaseline(initialTasks);

  const renderResult = render(
    <WorkspaceProvider store={store}>
      <App
        remote={remote}
        manager={manager}
        retryBaseDelayMs={retryBaseDelayMs}
        maxSyncRetries={3}
      />
    </WorkspaceProvider>,
  );

  return { store, writer, persistence, remote, manager, ...renderResult };
}

describe("Collaboration & Sync integration", () => {
  it("optimistically saves locally to IndexedDB and syncs pending changes on Sync now", async () => {
    vi.useFakeTimers();
    const { store, writer, persistence, remote } = setupIntegratedWorkspace([
      makeTask("t1", "Initial Task", "todo"),
    ]);

    expect(screen.getByTestId("topbar-sync-status").textContent).toContain(
      "Synced",
    );

    // Edit task optimistically via Task Editor Modal
    fireEvent.click(
      screen.getByText("Initial Task").closest<HTMLElement>("[data-task-id]")!,
    );
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Title *"), {
      target: { value: "Updated Optimistic" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));

    expect(store.getTask("t1")?.title).toBe("Updated Optimistic");
    expect(store.getState().sync.status).toBe("pending");
    expect(screen.getByTestId("topbar-sync-status").textContent).toContain(
      "Pending sync (1)",
    );

    // Local IndexedDB persistence still fires independently
    await vi.advanceTimersByTimeAsync(60);
    expect(writer.putMany).toHaveBeenCalledTimes(1);
    expect(remote.getTask("t1")?.title).toBe("Initial Task");

    // Trigger manual sync
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
      await vi.runAllTimersAsync();
    });

    expect(remote.getTask("t1")?.title).toBe("Updated Optimistic");
    expect(store.getState().sync.status).toBe("synced");
    expect(screen.getByTestId("topbar-sync-status").textContent).toContain(
      "Synced",
    );

    persistence.stop();
  });

  it("handles failed sync, exponential auto-retry, manual retry, and rollback", async () => {
    vi.useFakeTimers();
    const { store, writer, persistence, remote } = setupIntegratedWorkspace(
      [makeTask("t1", "Task One", "todo")],
      { failureRate: 1 },
      100,
    );

    act(() => {
      store.updateTask("t1", { title: "Local Edit" });
    });

    // First manual sync fails -> schedules auto-retry #1 in 100ms
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    });

    expect(store.getState().sync.status).toBe("failed");
    expect(screen.getByRole("alert").textContent).toContain(
      "Simulated network failure",
    );
    expect(
      screen.getByText(/Auto-retry 1\/3 scheduled in 100ms/i),
    ).toBeTruthy();

    // Auto-retry #1 at 100ms still fails -> schedules auto-retry #2 in 200ms
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(
      screen.getByText(/Auto-retry 2\/3 scheduled in 200ms/i),
    ).toBeTruthy();

    // Recover remote before auto-retry #2 at 200ms -> succeeds automatically
    remote.setFailureRate(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(store.getState().sync.status).toBe("synced");
    expect(remote.getTask("t1")?.title).toBe("Local Edit");

    // Fail again, test manual Retry sync and Rollback pending
    remote.setFailureRate(1);
    act(() => {
      store.updateTask("t1", { title: "Discardable Edit" });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    });
    expect(store.getState().sync.status).toBe("failed");

    // Manual retry succeeds when remote recovers
    remote.setFailureRate(0);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));
    });
    expect(store.getState().sync.status).toBe("synced");
    expect(remote.getTask("t1")?.title).toBe("Discardable Edit");

    // Make a new pending edit and roll it back to baseline
    act(() => {
      store.updateTask("t1", { title: "To Rollback" });
    });
    expect(store.getTask("t1")?.title).toBe("To Rollback");

    fireEvent.click(screen.getByRole("button", { name: "Rollback pending" }));
    expect(store.getTask("t1")?.title).toBe("Discardable Edit");
    expect(store.getState().sync.status).toBe("idle");

    await vi.advanceTimersByTimeAsync(60);
    expect(writer.putMany).toHaveBeenCalled();

    persistence.stop();
  });

  it("handles offline detection, local IndexedDB persistence while offline, and auto-sync when online", async () => {
    vi.useFakeTimers();
    const { store, writer, persistence, remote } = setupIntegratedWorkspace([
      makeTask("t1", "Offline Task", "todo"),
    ]);

    // Trigger browser offline event
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    expect(
      screen.getByText(/Offline mode active\. Changes are saved locally/i),
    ).toBeTruthy();
    const syncButton = screen.getByRole("button", {
      name: "Sync now",
    }) as HTMLButtonElement;
    expect(syncButton.disabled).toBe(true);

    // Edit while offline -> local store + IndexedDB persist, remote unchanged
    act(() => {
      store.updateTask("t1", { title: "Edited Offline" });
    });

    await vi.advanceTimersByTimeAsync(60);
    expect(writer.putMany).toHaveBeenCalledTimes(1);
    expect(remote.getTask("t1")?.title).toBe("Offline Task");
    expect(store.getState().sync.status).toBe("pending");

    // Trigger browser online event -> queued offline edit syncs automatically
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.runAllTimersAsync();
    });

    expect(store.getState().sync.status).toBe("synced");
    expect(remote.getTask("t1")?.title).toBe("Edited Offline");
    expect(
      screen.queryByText(/Offline mode active\. Changes are saved locally/i),
    ).toBeNull();

    persistence.stop();
  });

  it("detects conflicts and resolves with Keep remote or Keep local without entering undo history", async () => {
    vi.useFakeTimers();
    const { store, writer, persistence, remote } = setupIntegratedWorkspace([
      makeTask("t1", "Base Title", "todo"),
    ]);

    // 1. Conflict resolved with Keep remote version
    act(() => {
      store.updateTask("t1", { title: "Local Conflict" });
      remote.simulateRemoteEdit("t1", { title: "Remote Conflict" });
    });
    const historyBeforeResolve = store.historySize;

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    });

    const modal = screen.getByRole("dialog");
    expect(within(modal).getByText("Local Conflict")).toBeTruthy();
    expect(within(modal).getByText("Remote Conflict")).toBeTruthy();

    fireEvent.click(
      within(modal).getByRole("button", { name: "Keep remote version" }),
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.getTask("t1")?.title).toBe("Remote Conflict");
    expect(remote.getTask("t1")?.title).toBe("Remote Conflict");
    expect(store.getState().sync.status).toBe("synced");
    expect(store.historySize).toBe(historyBeforeResolve);

    // IndexedDB receives resolved remote task
    await vi.advanceTimersByTimeAsync(60);
    expect(writer.putMany).toHaveBeenCalled();

    // 2. Conflict resolved with Keep local version
    act(() => {
      store.updateTask("t1", { title: "Local Winner" });
      remote.simulateRemoteEdit("t1", { title: "Remote Loser" });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    });

    const secondModal = screen.getByRole("dialog");
    fireEvent.click(
      within(secondModal).getByRole("button", { name: "Keep local version" }),
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.getTask("t1")?.title).toBe("Local Winner");
    expect(remote.getTask("t1")?.title).toBe("Local Winner");
    expect(store.getState().sync.status).toBe("synced");

    persistence.stop();
  });

  it("cleans up window listeners, retry timers, and SyncManager subscriptions on unmount", async () => {
    vi.useFakeTimers();
    const removeListenerSpy = vi.spyOn(window, "removeEventListener");

    const { store, persistence, unmount } = setupIntegratedWorkspace(
      [makeTask("t1", "Cleanup Task", "todo")],
      { failureRate: 1 },
      100,
    );

    // Schedule a pending retry timer
    act(() => {
      store.updateTask("t1", { title: "Pending Before Unmount" });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    });
    expect(store.getState().sync.status).toBe("failed");

    // Mark baseline before unmount to watch if store commits still update sync after unmount
    unmount();

    expect(removeListenerSpy).toHaveBeenCalledWith(
      "online",
      expect.any(Function),
    );
    expect(removeListenerSpy).toHaveBeenCalledWith(
      "offline",
      expect.any(Function),
    );

    // Advancing timers must not trigger another sync after unmount
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });

    // Mutating store after unmount must not be tracked by disposed SyncManager
    store.patchSyncState({ status: "synced", pendingTaskIds: [] });
    store.updateTask("t1", { title: "After Unmount" });
    expect(store.getState().sync.status).toBe("synced");
    expect(store.getState().sync.pendingTaskIds).toEqual([]);

    persistence.stop();
  });

  it("preserves active SyncManager tracking, sync, and IndexedDB persistence through React StrictMode and cleans up on unmount", async () => {
    vi.useFakeTimers();

    const initialTasks = [makeTask("t1", "StrictMode Task", "todo")];
    const store = new WorkspaceStore(initialTasks);
    const writer: TaskWriter = {
      putMany: vi.fn(async () => undefined),
      deleteMany: vi.fn(async () => undefined),
    };
    const persistence = new PersistenceCoordinator(writer, store, {
      debounceMs: 40,
    });
    persistence.start();

    const remote = new MockRemoteServer({ latencyMs: 0, failureRate: 0 });
    remote.seed(initialTasks);

    const manager = new SyncManager(store, remote);
    manager.markBaseline(initialTasks);

    const trackSpy = vi.spyOn(manager, "trackChanges");
    const disposeSpy = vi.spyOn(manager, "dispose");
    const removeListenerSpy = vi.spyOn(window, "removeEventListener");

    const { unmount } = render(
      <StrictMode>
        <WorkspaceProvider store={store}>
          <App remote={remote} manager={manager} retryBaseDelayMs={100} />
        </WorkspaceProvider>
      </StrictMode>,
    );

    // StrictMode mounts -> cleans up -> remounts, leaving tracking active
    expect(trackSpy).toHaveBeenCalledTimes(2);
    expect(disposeSpy).toHaveBeenCalledTimes(1);

    // Updating a task after StrictMode cycle must mark it pending
    act(() => {
      store.updateTask("t1", { title: "StrictMode Updated" });
    });

    expect(store.getState().sync.status).toBe("pending");
    expect(store.getState().sync.pendingTaskIds).toEqual(["t1"]);

    // Local PersistenceCoordinator continues writing independently
    await vi.advanceTimersByTimeAsync(60);
    expect(writer.putMany).toHaveBeenCalledTimes(1);

    // Manual sync succeeds and clears pending state
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    });

    expect(store.getState().sync.status).toBe("synced");
    expect(store.getState().sync.pendingTaskIds).toEqual([]);
    expect(remote.getTask("t1")?.title).toBe("StrictMode Updated");

    // Unmount cleans up subscriptions and window event listeners
    unmount();

    expect(disposeSpy).toHaveBeenCalledTimes(2);
    expect(removeListenerSpy).toHaveBeenCalledWith(
      "online",
      expect.any(Function),
    );
    expect(removeListenerSpy).toHaveBeenCalledWith(
      "offline",
      expect.any(Function),
    );

    store.updateTask("t1", { title: "After StrictMode Unmount" });
    expect(store.getState().sync.status).toBe("synced");
    expect(store.getState().sync.pendingTaskIds).toEqual([]);

    persistence.stop();
  });
});
