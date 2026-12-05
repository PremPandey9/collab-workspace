import { useEffect, useMemo, useState } from "react";
import DataGrid from "./DataGrid";
import { useWorkspaceState } from "../store/react";
import type { WorkspaceStore } from "../store/workspaceStore";
import type {
  FilterAST,
  FilterCondition,
  Task,
  TaskPriority,
  TaskStatus,
} from "../types/workspace";
import {
  TaskProcessorClient,
  type WorkerFactory,
} from "../workers/taskProcessorClient";
import type {
  SortDirection,
  SortField,
  SortSpec,
} from "../workers/processTasks";
import "./taskWorkspaceGrid.css";

export interface TaskGridInitialQuery {
  search?: string;
  status?: TaskStatus | "all";
  priority?: TaskPriority | "all";
  assignee?: string;
  dueBefore?: string;
  sortField?: SortField;
  sortDirection?: SortDirection;
}

export interface TaskWorkspaceGridProps {
  store: WorkspaceStore;
  height?: number;
  resolveAssignee?: (assigneeId: string) => string;
  onRowClick?: (task: Task) => void;
  initialQuery?: TaskGridInitialQuery;
  workerFactory?: WorkerFactory;
  /*
   * Optional host-level FilterAST, such as a saved view or a filter builder.
   * It is AND-ed with the grid's own toolbar conditions.
   */
  filter?: FilterAST | null;
  searchQuery?: string;
}

const UNASSIGNED = "__unassigned__";

const SORT_FIELDS: readonly { value: SortField; label: string }[] = [
  { value: "title", label: "Title" },
  { value: "priority", label: "Priority" },
  { value: "dueDate", label: "Due date" },
  { value: "updatedAt", label: "Updated date" },
];

export default function TaskWorkspaceGrid({
  store,
  height = 520,
  resolveAssignee,
  onRowClick,
  initialQuery,
  workerFactory,
  filter: externalFilter,
  searchQuery: externalSearchQuery,
}: TaskWorkspaceGridProps) {
  const state = useWorkspaceState(store);

  const [client, setClient] = useState<TaskProcessorClient | null>(null);
  const [search, setSearch] = useState(initialQuery?.search ?? "");
  const effectiveSearch =
    externalSearchQuery !== undefined ? externalSearchQuery.trim() : search;
  const [status, setStatus] = useState<TaskStatus | "all">(
    initialQuery?.status ?? "all",
  );
  const [priority, setPriority] = useState<TaskPriority | "all">(
    initialQuery?.priority ?? "all",
  );
  const [assignee, setAssignee] = useState(initialQuery?.assignee ?? "all");
  const [dueBefore, setDueBefore] = useState(initialQuery?.dueBefore ?? "");
  const [sortField, setSortField] = useState<SortField>(
    initialQuery?.sortField ?? "updatedAt",
  );
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    initialQuery?.sortDirection ?? "desc",
  );

  const [ids, setIds] = useState<string[]>(() =>
    store.getTasks().map((task) => task.id),
  );
  const [total, setTotal] = useState(store.getTaskCount());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    const instance = new TaskProcessorClient({
      workerFactory,
      onError: (message) => setError(message),
    });
    setClient(instance);
    return () => instance.dispose();
  }, [workerFactory]);

  useEffect(() => {
    if (!client) return;
    client.setTasks(store.getTasks());
  }, [client, state, store]);

  const filter = useMemo<FilterAST | null>(() => {
    const conditions: FilterCondition[] = [];

    if (status !== "all") {
      conditions.push({
        type: "condition",
        field: "status",
        operator: "equals",
        value: status,
      });
    }
    if (priority !== "all") {
      conditions.push({
        type: "condition",
        field: "priority",
        operator: "equals",
        value: priority,
      });
    }
    if (assignee !== "all") {
      conditions.push({
        type: "condition",
        field: "assigneeId",
        operator: "equals",
        value: assignee === UNASSIGNED ? "" : assignee,
      });
    }
    if (dueBefore.trim() !== "") {
      conditions.push({
        type: "condition",
        field: "dueDate",
        operator: "less-than",
        value: dueBefore,
      });
    }

    if (conditions.length === 0) return null;
    if (conditions.length === 1) return conditions[0] ?? null;
    return { type: "group", operator: "AND", conditions };
  }, [status, priority, assignee, dueBefore]);

  const queryFilter = useMemo<FilterAST | null>(() => {
    if (!externalFilter) return filter;
    if (!filter) return externalFilter;
    return {
      type: "group",
      operator: "AND",
      conditions: [filter, externalFilter],
    };
  }, [filter, externalFilter]);

  const sort = useMemo<SortSpec>(
    () => ({ field: sortField, direction: sortDirection }),
    [sortField, sortDirection],
  );

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      client
        .query({ search: effectiveSearch, filter: queryFilter, sort })
        .then((result) => {
          if (cancelled) return;
          setIds(result.taskIds);
          setTotal(result.total);
          setLoading(false);
        })
        .catch((caught: unknown) => {
          if (cancelled) return;
          setError(
            caught instanceof Error ? caught.message : "Worker query failed.",
          );
          setLoading(false);
        });
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [client, state, effectiveSearch, queryFilter, sort, retryNonce]);

  const assigneeOptions = useMemo(() => {
    const names = new Map<string, string>();
    for (const task of Object.values(state.tasksById)) {
      if (task.assigneeId) {
        names.set(
          task.assigneeId,
          resolveAssignee?.(task.assigneeId) ?? task.assigneeId,
        );
      }
    }
    return [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [state.tasksById, resolveAssignee]);

  const tasks = useMemo(
    () =>
      ids
        .map((id) => state.tasksById[id])
        .filter((task): task is Task => Boolean(task)),
    [ids, state.tasksById],
  );

  const clearFilters = () => {
    setSearch("");
    setStatus("all");
    setPriority("all");
    setAssignee("all");
    setDueBefore("");
    setSortField("updatedAt");
    setSortDirection("desc");
  };

  return (
    <section className="tw">
      <div className="tw-toolbar" aria-label="Search, filter and sort tasks">
        {externalSearchQuery === undefined && (
          <input
            className="tw-search"
            type="search"
            value={search}
            placeholder="Search task titles and descriptions..."
            aria-label="Search tasks by title or description"
            onChange={(event) => setSearch(event.target.value)}
          />
        )}


        <select
          className="tw-select"
          aria-label="Filter by status"
          value={status}
          onChange={(event) =>
            setStatus(event.target.value as TaskStatus | "all")
          }
        >
          <option value="all">All statuses</option>
          <option value="todo">To do</option>
          <option value="in-progress">In progress</option>
          <option value="review">Review</option>
          <option value="done">Done</option>
        </select>

        <select
          className="tw-select"
          aria-label="Filter by priority"
          value={priority}
          onChange={(event) =>
            setPriority(event.target.value as TaskPriority | "all")
          }
        >
          <option value="all">All priorities</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </select>

        <select
          className="tw-select"
          aria-label="Filter by assignee"
          value={assignee}
          onChange={(event) => setAssignee(event.target.value)}
        >
          <option value="all">All assignees</option>
          <option value={UNASSIGNED}>Unassigned</option>
          {assigneeOptions.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>

        <label className="tw-date">
          <span>Due before</span>
          <input
            type="date"
            value={dueBefore}
            onChange={(event) => setDueBefore(event.target.value)}
          />
        </label>

        <select
          className="tw-select"
          aria-label="Sort by"
          value={sortField}
          onChange={(event) => setSortField(event.target.value as SortField)}
        >
          {SORT_FIELDS.map((field) => (
            <option key={field.value} value={field.value}>
              Sort: {field.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="tw-button"
          onClick={() =>
            setSortDirection((current) =>
              current === "asc" ? "desc" : "asc",
            )
          }
        >
          {sortDirection === "asc" ? "Ascending" : "Descending"}
        </button>

        <button type="button" className="tw-button" onClick={clearFilters}>
          Clear
        </button>
      </div>

      <div className="tw-status">
        <span role="status" aria-live="polite" className="tw-count">
          {loading ? "Processing in worker…" : `${total} matching tasks`}
          <span className="tw-total"> / {state.orderByStatus ? Object.keys(state.tasksById).length : 0} total</span>
        </span>
        {error !== null && (
          <span className="tw-error" role="alert">
            Worker error: {error}
            <button
              type="button"
              className="tw-retry"
              onClick={() => setRetryNonce((value) => value + 1)}
            >
              Retry
            </button>
          </span>
        )}
      </div>

      <DataGrid
        tasks={tasks}
        height={height}
        resolveAssignee={resolveAssignee}
        onRowClick={onRowClick}
      />
    </section>
  );
}
