
import { describe, expect, it, vi } from "vitest";
import {
  TaskProcessorClient,
  type WorkerLike,
} from "../src/workers/taskProcessorClient";
import type { Task } from "../src/types/workspace";

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  sent: unknown[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.sent.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  reply(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

function makeTask(): Task {
  return {
    id: "t-1",
    title: "Task",
    description: "Test description",
    status: "todo",
    priority: "medium",
    assigneeId: null,
    dueDate: null,
    tags: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const emptyQuery = {
  search: "",
  filter: null,
  sort: null,
};

describe("TaskProcessorClient", () => {
  it("sends the task snapshot to the worker", () => {
    const worker = new FakeWorker();
    const client = new TaskProcessorClient({
      workerFactory: () => worker,
    });

    client.setTasks([makeTask()]);

    expect(worker.sent[0]).toMatchObject({ type: "SET_TASKS" });
    expect(worker.sent[1]).toMatchObject({ type: "SET_TASKS" });

    client.dispose();
  });

  it("resolves a query by request id", async () => {
    const worker = new FakeWorker();
    const client = new TaskProcessorClient({
      workerFactory: () => worker,
    });

    const promise = client.query(emptyQuery);
    const sent = worker.sent.at(-1) as { requestId: number };

    worker.reply({
      type: "RESULT",
      requestId: sent.requestId,
      taskIds: ["t-1"],
      total: 1,
    });

    await expect(promise).resolves.toEqual({
      taskIds: ["t-1"],
      total: 1,
    });

    client.dispose();
  });

  it("rejects a query when the worker reports a query error", async () => {
    const worker = new FakeWorker();
    const client = new TaskProcessorClient({
      workerFactory: () => worker,
    });

    const promise = client.query(emptyQuery);
    const sent = worker.sent.at(-1) as { requestId: number };

    worker.reply({
      type: "ERROR",
      requestId: sent.requestId,
      message: "Bad query",
    });

    await expect(promise).rejects.toThrow("Bad query");

    client.dispose();
  });

  it("falls back to main-thread processing when worker creation fails", async () => {
    const onError = vi.fn();

    const client = new TaskProcessorClient({
      workerFactory: () => {
        throw new Error("Worker unavailable");
      },
      onError,
    });

    client.setTasks([makeTask()]);

    await expect(client.query(emptyQuery)).resolves.toEqual({
      taskIds: ["t-1"],
      total: 1,
    });

    expect(onError).toHaveBeenCalledWith(
      "Unable to start the task worker. Using main-thread processing.",
    );

    client.dispose();
  });

  it("falls back to main-thread processing when the worker crashes", async () => {
    const worker = new FakeWorker();
    const onError = vi.fn();

    const client = new TaskProcessorClient({
      workerFactory: () => worker,
      onError,
    });

    client.setTasks([makeTask()]);

    const promise = client.query(emptyQuery);

    worker.onerror?.({ message: "Worker crashed" } as ErrorEvent);

    await expect(promise).resolves.toEqual({
      taskIds: ["t-1"],
      total: 1,
    });

    expect(worker.terminated).toBe(true);
    expect(onError).toHaveBeenCalledWith(
      expect.stringContaining("Worker crashed"),
    );

    client.dispose();
  });

  it("falls back to main-thread processing when a request times out", async () => {
    vi.useFakeTimers();

    const worker = new FakeWorker();
    const client = new TaskProcessorClient({
      workerFactory: () => worker,
      timeoutMs: 25,
    });

    try {
      client.setTasks([makeTask()]);

      const promise = client.query(emptyQuery);

      const assertion = expect(promise).resolves.toEqual({
        taskIds: ["t-1"],
        total: 1,
      });

      await vi.advanceTimersByTimeAsync(30);
      await assertion;

      expect(worker.terminated).toBe(true);
    } finally {
      client.dispose();
      vi.useRealTimers();
    }
  });
});
