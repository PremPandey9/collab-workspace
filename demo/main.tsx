import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import ConflictModal from "../src/components/ConflictModal";
import SyncPanel from "../src/components/SyncPanel";
import TaskWorkspaceGrid, {
  type TaskGridInitialQuery,
} from "../src/components/TaskWorkspaceGrid";
import {
  PersistenceCoordinator,
  type TaskWriter,
} from "../src/persistence/persistenceCoordinator";
import { IndexedDbTaskRepository } from "../src/persistence/taskRepository";
import {
  WorkspaceProvider,
  useWorkspaceStore,
} from "../src/store/context";
import { useWorkspaceState } from "../src/store/react";
import { WorkspaceStore } from "../src/store/workspaceStore";
import { MockRemoteServer } from "../src/sync/mockRemote";
import { SyncManager, type SyncConflict, type SyncOutcome } from "../src/sync/syncManager";
import type { Task, TaskPriority, TaskStatus } from "../src/types/workspace";
import type { SortField } from "../src/workers/processTasks";
import "./demo.css";

const TASK_COUNT = 1000;
const BASE_TIME = Date.UTC(2026, 0, 1, 9, 0, 0);
const DAY = 86_400_000;

const STATUSES: readonly TaskStatus[] = [
  "todo",
  "todo",
  "in-progress",
  "in-progress",
  "review",
  "done",
  "todo",
  "in-progress",
  "done",
];

const PRIORITIES: readonly TaskPriority[] = [
  "low",
  "medium",
  "medium",
  "high",
  "urgent",
  "medium",
  "low",
  "high",
];

const PEOPLE = [
  { id: "u-1", name: "Prem Pandey" },
  { id: "u-2", name: "Abhijithu K R" },
  { id: "u-3", name: "Ananya Menon" },
  { id: "u-4", name: "Rahul Nair" },
  { id: "u-5", name: "Sneha Iyer" },
  { id: "u-6", name: "Vikram Das" },
  { id: "u-7", name: "Meera Krishnan" },
  { id: "u-8", name: "Arjun Pillai" },
] as const;

const ASSIGNEE_NAMES = new Map<string, string>(
  PEOPLE.map((person) => [person.id, person.name]),
);

const VERBS = [
  "Implement",
  "Review",
  "Design",
  "Test",
  "Document",
  "Refactor",
  "Profile",
  "Ship",
  "Triage",
  "Plan",
] as const;

const SUBJECTS = [
  "offline sync queue",
  "virtualized task grid",
  "command history edge cases",
  "IndexedDB migration",
  "worker search pipeline",
  "conflict resolution modal",
  "kanban drag physics",
  "keyboard navigation",
  "large dataset seeding",
  "sync retry backoff",
] as const;

const STATUS_PARAMS = new Set(["all", "todo", "in-progress", "review", "done"]);
const PRIORITY_PARAMS = new Set(["all", "low", "medium", "high", "urgent"]);
const SORT_PARAMS = new Set(["title", "priority", "dueDate", "updatedAt"]);

type StorageSource = "database" | "seed" | "fallback";

function iso(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

function seedTasks(count: number): Task[] {
  return Array.from({ length: count }, (_, index) => {
    const status = STATUSES[index % STATUSES.length];
    const priority = PRIORITIES[index % PRIORITIES.length];
    const person = PEOPLE[index % PEOPLE.length];
    const verb = VERBS[index % VERBS.length];
    const subject = SUBJECTS[(index * 3) % SUBJECTS.length];
    const hasAssignee = index % 11 !== 0;
    const hasDueDate = index % 7 !== 0;
    const createdAt = BASE_TIME + index * 3_600_000;

    return {
      id: `task-${index + 1}`,
      title: `${verb} ${subject} (${index + 1})`,
      description: `Seeded workspace task ${index + 1} for virtualization testing.`,
      status,
      priority,
      assigneeId: hasAssignee ? person.id : null,
      dueDate: hasDueDate ? iso(BASE_TIME + ((index * 3) % 120) * DAY) : null,
      tags: index % 4 === 0 ? ["engine"] : [],
      createdAt: iso(createdAt),
      updatedAt: iso(createdAt + ((index * 7) % 72) * 3_600_000),
    };
  });
}

function readInitialQuery(params: URLSearchParams): TaskGridInitialQuery {
  const status = params.get("status");
  const priority = params.get("priority");
  const sort = params.get("sort");
  return {
    search: params.get("q") ?? "",
    status:
      status && STATUS_PARAMS.has(status)
        ? (status as TaskStatus | "all")
        : "all",
    priority:
      priority && PRIORITY_PARAMS.has(priority)
        ? (priority as TaskPriority | "all")
        : "all",
    assignee: params.get("assignee") ?? "all",
    dueBefore: params.get("due") ?? "",
    sortField:
      sort && SORT_PARAMS.has(sort) ? (sort as SortField) : "updatedAt",
    sortDirection: params.get("dir") === "asc" ? "asc" : "desc",
  };
}

const nullWriter: TaskWriter = {
  putMany: async () => undefined,
  deleteMany: async () => undefined,
};

interface DemoProps {
  remote: MockRemoteServer;
  manager: SyncManager;
  params: URLSearchParams;
  storageSource: StorageSource;
  storageError: string | null;
}

const STORAGE_LABELS: Record<StorageSource, string> = {
  database: "IndexedDB",
  seed: "Seeded + saved",
  fallback: "Memory fallback",
};

function stripDemoSuffix(title: string): string {
  return title.replace(/ · (local|remote)( \d+)?$/, "");
}

function Demo({
  remote,
  manager,
  params,
  storageSource,
  storageError,
}: DemoProps) {
  const store = useWorkspaceStore();
  const state = useWorkspaceState(store);
  const [online, setOnline] = useState(() => params.get("offline") !== "1");
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const openedAutoConflict = useRef(false);
  const openedAutoPending = useRef(false);

  const initialQuery = useMemo(() => readInitialQuery(params), [params]);
  const resolveAssignee = useCallback(
    (id: string) => ASSIGNEE_NAMES.get(id) ?? id,
    [],
  );

  const handleOutcome = useCallback((outcome: SyncOutcome) => {
    setConflicts(outcome.status === "conflict" ? outcome.conflicts : []);
  }, []);

  const handleSync = useCallback(async () => {
    const outcome = await manager.sync();
    handleOutcome(outcome);
  }, [manager, handleOutcome]);

  const handleRollback = useCallback(() => {
    if (!manager.rollback()) return;
    handleOutcome({ status: "idle" });
  }, [manager, handleOutcome]);

  const handleResolve = useCallback(
    (taskId: string, choice: "local" | "remote") => {
      manager.resolveConflict(taskId, choice);
      setConflicts(manager.getConflicts());
    },
    [manager],
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  useEffect(() => {
    if (openedAutoPending.current || params.get("pending") !== "1") return;
    openedAutoPending.current = true;
    const task = store.getTasks()[0];
    if (!task) return;
    store.updateTask(task.id, {
      title: `${stripDemoSuffix(task.title)} · local`,
    });
  }, [params, store]);

  useEffect(() => {
    if (openedAutoConflict.current || params.get("conflict") !== "1") return;
    openedAutoConflict.current = true;
    const task = store.getTasks()[0];
    if (!task) return;
    const base = stripDemoSuffix(task.title);
    store.updateTask(task.id, { title: `${base} · local` });
    remote.simulateRemoteEdit(task.id, { title: `${base} · remote` });
    void manager.sync().then((outcome) => {
      if (outcome.status === "conflict") setConflicts(outcome.conflicts);
    });
  }, [params, remote, manager, store]);

  const totalTasks = Object.keys(state.tasksById).length;
  const pending = state.sync.pendingTaskIds.length;

  return (
    <main className="demo">
      <header className="demo-head">
        <div className="demo-intro">
          <p className="demo-eyebrow">TRACK A · WORKSPACE ENGINE</p>
          <h1>Offline-first task grid</h1>
          <p className="demo-sub">
            {totalTasks.toLocaleString()} tasks load from IndexedDB. Search,
            filter and sort run in a Web Worker; the mock sync panel exercises
            retry, rollback and conflict resolution without a server.
          </p>
        </div>

        <dl className="demo-stats">
          <div>
            <dt>Tasks</dt>
            <dd>{totalTasks.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Pending</dt>
            <dd>{pending}</dd>
          </div>
          <div>
            <dt>Sync</dt>
            <dd className="demo-stat-text">{state.sync.status}</dd>
          </div>
          <div>
            <dt>Storage</dt>
            <dd className="demo-stat-text">
              {STORAGE_LABELS[storageSource]}
            </dd>
          </div>
        </dl>
      </header>

      {!online && (
        <p className="demo-banner demo-banner-offline" role="status">
          Offline. Edits are saved to IndexedDB now and stay pending until you
          sync again.
        </p>
      )}

      {storageError !== null && (
        <p className="demo-banner demo-banner-error" role="alert">
          IndexedDB unavailable ({storageError}). Running from memory; changes
          will not survive a reload.
        </p>
      )}

      <SyncPanel
        store={store}
        manager={manager}
        remote={remote}
        online={online}
        onToggleOnline={() => setOnline((current) => !current)}
        onSync={handleSync}
        onRollback={handleRollback}
      />

      <section className="demo-grid-section" aria-label="Worker-backed task grid">
        <div className="demo-section-head">
          <h2>Worker-backed grid</h2>
          <p>
            Filter AST + sort spec cross the worker boundary; the main thread
            only receives matching task IDs and a total.
          </p>
        </div>
        <TaskWorkspaceGrid
          store={store}
          initialQuery={initialQuery}
          height={520}
          resolveAssignee={resolveAssignee}
        />
      </section>

      <ConflictModal
        conflicts={conflicts}
        resolveAssignee={resolveAssignee}
        onResolve={handleResolve}
      />
    </main>
  );
}

async function bootstrap(): Promise<void> {
  const repository = new IndexedDbTaskRepository();
  let tasks: Task[];
  let storageSource: StorageSource;
  let storageError: string | null = null;

  try {
    tasks = await repository.getAll();
    if (tasks.length === 0) {
      tasks = seedTasks(TASK_COUNT);
      await repository.putMany(tasks);
      storageSource = "seed";
    } else {
      storageSource = "database";
    }
  } catch (error) {
    tasks = seedTasks(TASK_COUNT);
    storageSource = "fallback";
    storageError = error instanceof Error ? error.message : String(error);
  }

  const store = new WorkspaceStore(tasks);
  const writer = storageSource === "fallback" ? nullWriter : repository;
  const coordinator = new PersistenceCoordinator(writer, store, {
    onError: (error) => console.error("Persistence failed:", error),
  });
  coordinator.start();

  const remote = new MockRemoteServer({ latencyMs: 650, failureRate: 0 });
  remote.seed(tasks);

  const manager = new SyncManager(store, remote);
  manager.markBaseline(tasks);
  manager.trackChanges();

  const rootElement = document.getElementById("root");
  if (!rootElement) {
    throw new Error("Root element #root was not found.");
  }

  const params = new URLSearchParams(window.location.search);

  createRoot(rootElement).render(
    <StrictMode>
      <WorkspaceProvider store={store}>
        <Demo
          remote={remote}
          manager={manager}
          params={params}
          storageSource={storageSource}
          storageError={storageError}
        />
      </WorkspaceProvider>
    </StrictMode>,
  );
}

void bootstrap();
