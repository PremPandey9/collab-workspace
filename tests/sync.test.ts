
import { describe, expect, it } from "vitest";
import { WorkspaceStore } from "../src/store/workspaceStore";
import { MockRemoteServer } from "../src/sync/mockRemote";
import { SyncManager } from "../src/sync/syncManager";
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

function setup(options: { failureRate?: number; random?: () => number } = {}) {
  const tasks = [makeTask("a"), makeTask("b")];
  const store = new WorkspaceStore(tasks);
  const remote = new MockRemoteServer({
    latencyMs: 0,
    failureRate: options.failureRate ?? 0,
    random: options.random ?? (() => 1),
  });
  remote.seed(tasks);

  const manager = new SyncManager(store, remote);
  manager.markBaseline(tasks);
  manager.trackChanges();

  return { store, remote, manager, tasks };
}

describe("SyncManager", () => {
  it("marks local edits pending and syncs them to the remote", async () => {
    const { store, remote, manager } = setup();

    store.updateTask("a", { title: "Local edit" });

    expect(store.getState().sync.status).toBe("pending");
    expect(store.getState().sync.pendingTaskIds).toEqual(["a"]);

    const outcome = await manager.sync();

    expect(outcome.status).toBe("synced");
    expect(remote.getTask("a")?.title).toBe("Local edit");
    expect(store.getState().sync.status).toBe("synced");
    expect(store.getState().sync.pendingTaskIds).toEqual([]);
    manager.dispose();
  });

  it("keeps pending work after a network failure and succeeds on retry", async () => {
    const { store, remote, manager } = setup({
      failureRate: 1,
      random: () => 0,
    });

    store.updateTask("a", { title: "Needs retry" });
    const failed = await manager.sync();

    expect(failed.status).toBe("failed");
    expect(store.getState().sync.status).toBe("failed");
    expect(store.getState().sync.error).toContain("Simulated network failure");
    expect(store.getState().sync.pendingTaskIds).toEqual(["a"]);
    expect(remote.getTask("a")?.title).toBe("Task a");

    remote.setFailureRate(0);
    const retried = await manager.sync();

    expect(retried.status).toBe("synced");
    expect(remote.getTask("a")?.title).toBe("Needs retry");
    expect(store.getState().sync.pendingTaskIds).toEqual([]);
    manager.dispose();
  });

  it("rolls back pending changes to the last synced baseline", async () => {
    const { store, manager } = setup({ failureRate: 1, random: () => 0 });

    store.updateTask("a", { title: "Throw away" });
    await manager.sync();
    expect(store.getState().sync.status).toBe("failed");

    manager.rollback();

    expect(store.getTask("a")?.title).toBe("Task a");
    expect(store.getState().sync.status).toBe("idle");
    expect(store.getState().sync.pendingTaskIds).toEqual([]);
    manager.dispose();
  });

  it("syncs local creates and deletes", async () => {
    const { store, remote, manager } = setup();

    const created = store.createTask({ title: "Created locally" });
    store.deleteTask("b");

    expect(store.getState().sync.pendingTaskIds.sort()).toEqual(
      [created.id, "b"].sort(),
    );

    await manager.sync();

    expect(remote.getTask(created.id)?.title).toBe("Created locally");
    expect(remote.getTask("b")).toBeNull();
    expect(store.getState().sync.pendingTaskIds).toEqual([]);
    manager.dispose();
  });

  it("detects a conflict when the remote changed since the baseline", async () => {
    const { store, remote, manager } = setup();

    store.updateTask("a", { title: "Local version" });
    remote.simulateRemoteEdit("a", { title: "Remote version" });

    const outcome = await manager.sync();

    expect(outcome.status).toBe("conflict");
    expect(store.getState().sync.status).toBe("conflict");
    expect(store.getState().sync.pendingTaskIds).toEqual(["a"]);

    const conflicts = manager.getConflicts();

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.local?.title).toBe("Local version");
    expect(conflicts[0]?.remote?.title).toBe("Remote version");

    manager.dispose();
  });

  it("resolves a conflict by keeping the remote version", async () => {
    const { store, remote, manager } = setup();

    store.updateTask("a", { title: "Local version" });
    remote.simulateRemoteEdit("a", { title: "Remote version" });
    await manager.sync();

    manager.resolveConflict("a", "remote");

    expect(store.getTask("a")?.title).toBe("Remote version");
    expect(remote.getTask("a")?.title).toBe("Remote version");
    expect(store.getState().sync.status).toBe("synced");
    expect(store.getState().sync.pendingTaskIds).toEqual([]);
    expect(manager.getConflicts()).toHaveLength(0);

    manager.dispose();
  });

  it("resolves a conflict by keeping the local version", async () => {
    const { store, remote, manager } = setup();

    store.updateTask("a", { title: "Local version" });
    remote.simulateRemoteEdit("a", { title: "Remote version" });
    await manager.sync();

    manager.resolveConflict("a", "local");

    expect(store.getTask("a")?.title).toBe("Local version");
    expect(remote.getTask("a")?.title).toBe("Local version");
    expect(store.getState().sync.status).toBe("synced");
    expect(store.getState().sync.pendingTaskIds).toEqual([]);
    manager.dispose();
  });

  it("does not enter undo history for sync writes", async () => {
    const { store, manager } = setup();

    store.updateTask("a", { title: "Local version" });
    const historyBefore = store.historySize;

    await manager.sync();

    expect(store.historySize).toBe(historyBefore);
    manager.dispose();
  });
});
