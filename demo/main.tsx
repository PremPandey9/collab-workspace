import { useMemo, useState } from "react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import DataGrid from "../src/components/DataGrid";
import { useWorkspaceState } from "../src/store/react";
import { TASK_STATUSES, type WorkspaceState } from "../src/store/types";
import { WorkspaceStore } from "../src/store/workspaceStore";
import type { Task, TaskPriority, TaskStatus } from "../src/types/workspace";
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

/*
 * Demo-only display order: round-robin across status buckets so the first
 * screen shows every status type. The grid accepts any task order, which is
 * what the worker-driven sort in Task 3 will supply later.
 */
function interleaveByStatus(state: WorkspaceState): Task[] {
  const buckets = TASK_STATUSES.map((status) =>
    state.orderByStatus[status]
      .map((id) => state.tasksById[id])
      .filter((task): task is Task => Boolean(task)),
  );
  const result: Task[] = [];
  const longest = Math.max(...buckets.map((bucket) => bucket.length), 0);

  for (let round = 0; round < longest; round += 1) {
    for (const bucket of buckets) {
      const task = bucket[round];
      if (task) result.push(task);
    }
  }

  return result;
}

function Demo() {
  const [store] = useState(() => new WorkspaceStore(seedTasks(TASK_COUNT)));
  const state = useWorkspaceState(store);
  const [revision, setRevision] = useState(0);

  const tasks = useMemo(() => interleaveByStatus(state), [state]);
  const firstTaskId = state.orderByStatus.todo[0] ?? tasks[0]?.id;

  const updateFirstTask = () => {
    if (!firstTaskId) return;
    const nextRevision = revision + 1;
    const task = store.getTask(firstTaskId);
    if (!task) return;

    setRevision(nextRevision);
    store.updateTask(firstTaskId, {
      title: `${task.title.replace(/ · edit \d+$/, "")} · edit ${nextRevision}`,
      priority: nextRevision % 2 === 0 ? "urgent" : "high",
    });
  };

  return (
    <main className="demo">
      <header className="demo-head">
        <div className="demo-intro">
          <p className="demo-eyebrow">TRACK A · WORKSPACE ENGINE</p>
          <h1>Virtualized Task Grid</h1>
          <p className="demo-sub">
            {TASK_COUNT.toLocaleString()} seeded tasks in the store. The grid
            mounts only the visible window plus a small overscan buffer.
          </p>
        </div>

        <dl className="demo-stats">
          <div>
            <dt>Tasks</dt>
            <dd>{tasks.length.toLocaleString()}</dd>
          </div>
          <div>
            <dt>To do</dt>
            <dd>{state.orderByStatus.todo.length.toLocaleString()}</dd>
          </div>
          <div>
            <dt>History</dt>
            <dd>{store.historySize}</dd>
          </div>
        </dl>
      </header>

      <section className="demo-toolbar" aria-label="Store actions">
        <button
          type="button"
          className="demo-btn demo-btn-primary"
          onClick={updateFirstTask}
        >
          Update first task
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() => store.undo()}
          disabled={!store.canUndo}
        >
          Undo
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() => store.redo()}
          disabled={!store.canRedo}
        >
          Redo
        </button>
        <p className="demo-hint">
          Edit the store above and watch the grid re-render. Scroll the body to
          change which rows are mounted.
        </p>
      </section>

      <DataGrid
        tasks={tasks}
        height={560}
        resolveAssignee={(id) => ASSIGNEE_NAMES.get(id) ?? id}
      />
    </main>
  );
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root was not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
