import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PersistenceCoordinator } from "../src/persistence/persistenceCoordinator";
import { IndexedDbTaskRepository } from "../src/persistence/taskRepository";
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

let factory: IDBFactory;
let nextDatabase = 0;

beforeEach(() => {
  factory = new IDBFactory();
  nextDatabase += 1;
});

function createRepository(): IndexedDbTaskRepository {
  return new IndexedDbTaskRepository(`test-db-${nextDatabase}`, factory);
}

describe("IndexedDbTaskRepository", () => {
  it("saves, reads, updates and deletes tasks", async () => {
    const repository = createRepository();
    await repository.putMany([makeTask("a"), makeTask("b")]);

    expect((await repository.getAll()).map((task) => task.id).sort()).toEqual([
      "a",
      "b",
    ]);
    expect((await repository.getById("a"))?.title).toBe("Task a");
    expect(await repository.getById("missing")).toBeNull();

    await repository.put(makeTask("a", { title: "Updated" }));
    expect((await repository.getById("a"))?.title).toBe("Updated");

    await repository.delete("b");
    expect(await repository.getById("b")).toBeNull();
    expect(await repository.getAll()).toHaveLength(1);

    await repository.clear();
    expect(await repository.getAll()).toHaveLength(0);
    await repository.close();
  });

  it("rejects when the database cannot be opened", async () => {
    const brokenFactory = {
      open: () => {
        throw new Error("blocked");
      },
    } as unknown as IDBFactory;
    const repository = new IndexedDbTaskRepository("broken-db", brokenFactory);

    await expect(repository.getAll()).rejects.toThrow(
      "Could not open the local workspace database.",
    );
  });
});

describe("PersistenceCoordinator", () => {
  it("persists creates, updates and deletes, then reloads them", async () => {
    const repository = createRepository();
    const store = new WorkspaceStore([
      makeTask("a"),
      makeTask("c", { title: "Old" }),
    ]);
    const coordinator = new PersistenceCoordinator(repository, store, {
      debounceMs: 5,
    });
    coordinator.start();

    store.updateTask("a", { title: "Persisted" });
    const created = store.createTask({ title: "Brand new" });
    store.deleteTask("c");

    await coordinator.flush();
    coordinator.stop();

    const saved = await repository.getAll();
    expect(saved.map((task) => task.id).sort()).toEqual(
      ["a", created.id].sort(),
    );
    expect(saved.find((task) => task.id === "a")?.title).toBe("Persisted");
    expect(saved.find((task) => task.id === "c")).toBeUndefined();

    const reloaded = new WorkspaceStore(await repository.getAll());
    expect(reloaded.getTask("a")?.title).toBe("Persisted");
    expect(reloaded.getTask(created.id)?.title).toBe("Brand new");
    await repository.close();
  });

  it("keeps changes queued when a write fails and retries on the next flush", async () => {
    const store = new WorkspaceStore([makeTask("a")]);
    const onError = vi.fn();
    let shouldFail = true;
    const writes: Task[] = [];
    const writer = {
      putMany: async (tasks: readonly Task[]) => {
        if (shouldFail) throw new Error("disk full");
        writes.push(...tasks);
      },
      deleteMany: async () => undefined,
    };

    const coordinator = new PersistenceCoordinator(writer, store, {
      debounceMs: 5,
      onError,
    });
    coordinator.start();

    store.updateTask("a", { title: "Retry me" });
    await coordinator.flush();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(writes).toHaveLength(0);

    shouldFail = false;
    await coordinator.flush();
    expect(writes.find((task) => task.id === "a")?.title).toBe("Retry me");
    coordinator.stop();
  });

  it("persists changes captured while another flush is still running", async () => {
    const store = new WorkspaceStore([makeTask("a"), makeTask("b")]);

    let releaseFirstWrite!: () => void;
    let signalFirstWriteStarted!: () => void;

    const firstWriteStarted = new Promise<void>((resolve) => {
      signalFirstWriteStarted = resolve;
    });

    const writes: Task[][] = [];
    let writeCount = 0;

    const writer = {
      putMany: async (tasks: readonly Task[]) => {
        writeCount += 1;

        if (writeCount === 1) {
          signalFirstWriteStarted();
          await new Promise<void>((resolve) => {
            releaseFirstWrite = resolve;
          });
        }

        writes.push([...tasks]);
      },
      deleteMany: async () => undefined,
    };

    const coordinator = new PersistenceCoordinator(writer, store, {
      debounceMs: 10,
    });

    coordinator.start();

    store.updateTask("a", { title: "First update" });
    const firstFlush = coordinator.flush();

    await firstWriteStarted;

    store.updateTask("b", { title: "Second update" });

    // Allow the second debounce timer to fire while the first write is pending.
    await new Promise((resolve) => setTimeout(resolve, 25));

    releaseFirstWrite();
    await firstFlush;

    // Allow the scheduled follow-up flush to complete.
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(writeCount).toBe(2);
    expect(
      writes.flat().find((task) => task.id === "b")?.title,
    ).toBe("Second update");

    coordinator.stop();
  });
});
