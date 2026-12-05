import type { Task } from "../types/workspace";
import { processTasks, type TaskQuery } from "./processTasks";

interface SetTasksMessage {
  type: "SET_TASKS";
  tasks: Task[];
}

interface QueryMessage {
  type: "QUERY";
  requestId: number;
  query: TaskQuery;
}

type IncomingMessage = SetTasksMessage | QueryMessage;

interface ReadyResponse {
  type: "READY";
  count: number;
}

interface ResultResponse {
  type: "RESULT";
  requestId: number;
  taskIds: string[];
  total: number;
}

interface ErrorResponse {
  type: "ERROR";
  requestId?: number;
  message: string;
}

export type WorkerResponse = ReadyResponse | ResultResponse | ErrorResponse;

const scope = self as unknown as Worker;

let cache: Task[] = [];

scope.onmessage = (event: MessageEvent) => {
  const message = event.data as IncomingMessage;

  try {
    if (message.type === "SET_TASKS") {
      cache = message.tasks;
      scope.postMessage({ type: "READY", count: cache.length } satisfies ReadyResponse);
      return;
    }

    if (message.type === "QUERY") {
      const result = processTasks(cache, message.query);
      scope.postMessage({
        type: "RESULT",
        requestId: message.requestId,
        ...result,
      } satisfies ResultResponse);
      return;
    }

    scope.postMessage({
      type: "ERROR",
      message: "Unknown worker message.",
    } satisfies ErrorResponse);
  } catch (error) {
    scope.postMessage({
      type: "ERROR",
      requestId: message.type === "QUERY" ? message.requestId : undefined,
      message: error instanceof Error ? error.message : "Worker failed.",
    } satisfies ErrorResponse);
  }
};
