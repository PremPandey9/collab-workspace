import { describe, expect, it, vi } from "vitest";
import {
  TaskProcessorClient,
  WorkerRequestError,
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
    description: "",
    status: "todo",
    priority: "medium",
    assigneeId: null,
    dueDate: null,
    tags: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("TaskProcessorClient", () => {
  it("sends the task snapshot to the worker", () => {
    const worker = new FakeWorker();
    const client = new TaskProcessorClient({ workerFactory: () => worker });
    client.setTasks([makeTask()]);

    expect(worker.sent[0]).toMatchObject({ type: "SET_TASKS" });
    client.dispose();
  });

  it("resolves a query by request id", async () => {
    const worker = new FakeWorker();
    const client = new TaskProcessorClient({ workerFactory: () => worker });

    const promise = client.query({
      search: "",
      filter: null,
      sort: null,
    });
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

  it("rejects the request when the worker reports an error", async () => {
    const worker = new FakeWorker();
    const client = new TaskProcessorClient({ workerFactory: () => worker });

    const promise = client.query({ search: "", filter: null, sort: null });
    const sent = worker.sent.at(-1) as { requestId: number };
    worker.reply({
      type: "ERROR",
      requestId: sent.requestId,
      message: "Bad query",
    });

    await expect(promise).rejects.toThrow("Bad query");
    client.dispose();
  });

  it("rejects when the worker crashes", async () => {
    const worker = new FakeWorker();
    const onError = vi.fn();
    const client = new TaskProcessorClient({
      workerFactory: () => worker,
      onError,
    });

    const promise = client.query({ search: "", filter: null, sort: null });
    worker.onerror?.({ message: "Worker crashed" } as ErrorEvent);

    await expect(promise).rejects.toBeInstanceOf(WorkerRequestError);
    expect(onError).toHaveBeenCalledWith("Worker crashed");
    client.dispose();
  });

  it("times out a request that never answers", async () => {
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const client = new TaskProcessorClient({
      workerFactory: () => worker,
      timeoutMs: 25,
    });

    const assertion = expect(
      client.query({ search: "", filter: null, sort: null }),
    ).rejects.toThrow(/did not answer/);

    await vi.advanceTimersByTimeAsync(30);
    await assertion;
    vi.useRealTimers();
    client.dispose();
  });
});
