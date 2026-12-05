
import FilterBuilder from "./components/FilterBuilder";
import TaskWorkspaceGrid from "../../src/components/TaskWorkspaceGrid";
import CommandPalette from "./components/CommandPalette";
import ConflictModal from "../../src/components/ConflictModal";
import SyncPanel from "../../src/components/SyncPanel";
import TaskEditorModal, {
  type AssigneeOption,
  type TaskEditorSavePayload,
} from "./components/TaskEditorModal";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  Table2,
  Settings,
  Search,
  Plus,
  Bell,
  ChevronDown,
  Undo2,
  Redo2,
  Wifi,
  WifiOff,
} from "lucide-react";

import KanbanBoard from "./components/KanbanBoard";
import "./App.css";

import type {
  Task,
  TaskStatus,
  ViewMode,
  FilterAST,
  SyncStatus,
} from "../../src/types/workspace";

import { useWorkspace, useWorkspaceStore } from "../../src/store/context";
import type { TaskChanges } from "../../src/store/commands";
import { filterTasks } from "../../src/filters/evaluateFilter";
import { MockRemoteServer } from "../../src/sync/mockRemote";
import {
  SyncManager,
  type SyncConflict,
  type SyncOutcome,
} from "../../src/sync/syncManager";

const WORKSPACE_ASSIGNEES: readonly AssigneeOption[] = [
  { id: "u-1", name: "Prem Pandey" },
  { id: "u-2", name: "Abhijithu K R" },
  { id: "u-3", name: "Ananya Menon" },
  { id: "u-4", name: "Rahul Nair" },
  { id: "u-5", name: "Sneha Iyer" },
];

const ASSIGNEE_NAMES = new Map<string, string>(
  WORKSPACE_ASSIGNEES.map((person) => [person.id, person.name]),
);

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  const tag = target.tagName;

  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }

  if (target.isContentEditable) return true;

  const contentEditableHost = target.closest<HTMLElement>("[contenteditable]");

  if (contentEditableHost) {
    const value = contentEditableHost.getAttribute("contenteditable");

    if (value !== null && value.toLowerCase() !== "false") {
      return true;
    }
  }

  return false;
}

type TaskEditorState =
  | { mode: "create"; initialStatus: TaskStatus }
  | { mode: "edit"; taskId: string };

const STATUS_ORDER: readonly TaskStatus[] = [
  "todo",
  "in-progress",
  "review",
  "done",
];

function isFilterAST(value: unknown): value is FilterAST {
  if (!value || typeof value !== "object") return false;

  const node = value as Record<string, unknown>;

  if (node.type === "condition") {
    return (
      ["title", "status", "priority", "assigneeId", "dueDate"].includes(
        String(node.field),
      ) &&
      ["equals", "not-equals", "contains", "less-than", "greater-than"].includes(
        String(node.operator),
      ) &&
      typeof node.value === "string"
    );
  }

  if (node.type === "group") {
    return (
      (node.operator === "AND" || node.operator === "OR") &&
      Array.isArray(node.conditions) &&
      node.conditions.every(isFilterAST)
    );
  }

  return false;
}

interface SavedView {
  id: string;
  name: string;
  viewMode: ViewMode;
  filter: FilterAST | null;
  createdAt: string;
}

const DEFAULT_SYNC_RETRY_BASE_MS = 1_000;
const DEFAULT_MAX_SYNC_RETRIES = 3;

const SYNC_STATUS_LABELS: Record<SyncStatus, string> = {
  idle: "Idle",
  pending: "Pending sync",
  synced: "Synced",
  failed: "Sync failed",
  conflict: "Conflict",
};

export interface AppProps {
  remote?: MockRemoteServer;
  manager?: SyncManager;
  retryBaseDelayMs?: number;
  maxSyncRetries?: number;
}

function App({
  remote: propRemote,
  manager: propManager,
  retryBaseDelayMs = DEFAULT_SYNC_RETRY_BASE_MS,
  maxSyncRetries = DEFAULT_MAX_SYNC_RETRIES,
}: AppProps = {}) {
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [editorState, setEditorState] = useState<TaskEditorState | null>(null);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try { return localStorage.getItem("collabspace-theme") === "dark" ? "dark" : "light"; } catch { return "light"; }
  });
  const [compactMode, setCompactMode] = useState(() => {
    try { return localStorage.getItem("collabspace-compact") === "true"; } catch { return false; }
  });
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => {
    try { return localStorage.getItem("collabspace-notifications") !== "false"; } catch { return true; }
  });
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [online, setOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [retryNotice, setRetryNotice] = useState<string | null>(null);

  useEffect(() => {
    document.body.dataset.theme = theme;
    try { localStorage.setItem("collabspace-theme", theme); } catch { /* storage may be unavailable */ }
  }, [theme]);

  useEffect(() => {
    document.body.classList.toggle("compact-mode", compactMode);
    try { localStorage.setItem("collabspace-compact", String(compactMode)); } catch { /* storage may be unavailable */ }
  }, [compactMode]);

  useEffect(() => {
    try { localStorage.setItem("collabspace-notifications", String(notificationsEnabled)); } catch { /* storage may be unavailable */ }
  }, [notificationsEnabled]);

  const skipNextUrlUpdate = useRef(false);

  const store = useWorkspaceStore();
  const state = useWorkspace();

  const viewMode = state.view;
  const activeFilter = state.filters;

  // Create fallback sync dependencies only when they are not provided.
  const [fallbackSync] = useState(() => {
    if (propRemote && propManager) return null;

    const remoteInstance =
      propRemote ?? new MockRemoteServer({ latencyMs: 0, failureRate: 0 });

    const managerInstance =
      propManager ?? new SyncManager(store, remoteInstance);

    return {
      remote: remoteInstance,
      manager: managerInstance,
    };
  });

  const remote = propRemote ?? fallbackSync!.remote;
  const manager = propManager ?? fallbackSync!.manager;

  const initializedFallbackRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef(0);
  const wasOfflineRef = useRef(!online);
  const isMountedRef = useRef(true);

  const runSyncRef = useRef<() => Promise<void>>(async () => undefined);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  // Keep component lifecycle and retry timers safe.
  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      clearRetryTimer();
    };
  }, [clearRetryTimer]);

  // Initialize fallback remote data and start tracking workspace changes.
  useEffect(() => {
    if (!propManager && !initializedFallbackRef.current) {
      initializedFallbackRef.current = true;

      const currentTasks = store.getTasks();

      remote.seed(currentTasks);
      manager.markBaseline(currentTasks);
    }

    manager.trackChanges();

    return () => {
      manager.dispose();
    };
  }, [propManager, remote, manager, store]);

  // Listen for actual browser connectivity changes.
  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
    };

    const goOffline = () => {
      clearRetryTimer();
      setRetryNotice(null);
      setOnline(false);
    };

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [clearRetryTimer]);

  const handleSyncOutcome = useCallback(
    (outcome: SyncOutcome) => {
      if (!isMountedRef.current) return;

      clearRetryTimer();

      if (outcome.status === "conflict") {
        retryAttemptRef.current = 0;
        setRetryNotice(null);
        setConflicts(outcome.conflicts);
        return;
      }

      setConflicts([]);

      if (outcome.status === "failed") {
        if (online && retryAttemptRef.current < maxSyncRetries) {
          const attempt = retryAttemptRef.current + 1;

          const delayMs =
            retryBaseDelayMs * 2 ** retryAttemptRef.current;

          retryAttemptRef.current = attempt;

          const delayLabel =
            delayMs >= 1000
              ? `${Math.round(delayMs / 1000)}s`
              : `${delayMs}ms`;

          setRetryNotice(
            `Auto-retry ${attempt}/${maxSyncRetries} scheduled in ${delayLabel}.`,
          );

          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            void runSyncRef.current();
          }, delayMs);
        } else if (retryAttemptRef.current >= maxSyncRetries) {
          setRetryNotice(
            `Automatic retries exhausted (${maxSyncRetries}/${maxSyncRetries}). Use Retry sync or Rollback pending.`,
          );
        } else {
          setRetryNotice(null);
        }

        return;
      }

      retryAttemptRef.current = 0;
      setRetryNotice(null);
    },
    [clearRetryTimer, maxSyncRetries, online, retryBaseDelayMs],
  );

  const runSync = useCallback(async () => {
    if (!online || syncInFlightRef.current) return;

    syncInFlightRef.current = true;

    try {
      const outcome = await manager.sync();
      handleSyncOutcome(outcome);
    } finally {
      syncInFlightRef.current = false;
    }
  }, [handleSyncOutcome, manager, online]);

  useEffect(() => {
    runSyncRef.current = runSync;
  }, [runSync]);

  // Retry pending changes when connectivity returns.
  useEffect(() => {
    if (!online) {
      wasOfflineRef.current = true;
      clearRetryTimer();
      return;
    }

    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;

      const syncState = store.getState().sync;

      if (
        syncState.pendingTaskIds.length > 0 ||
        syncState.status === "failed"
      ) {
        retryAttemptRef.current = 0;
        void runSync();
      }
    }
  }, [online, clearRetryTimer, runSync, store]);

  const handleToggleOnline = useCallback(() => {
    setOnline((current) => {
      if (current) {
        clearRetryTimer();
        setRetryNotice(null);
        return false;
      }

      return true;
    });
  }, [clearRetryTimer]);

  const handleRollback = useCallback(() => {
    if (!manager.rollback()) return;

    handleSyncOutcome({ status: "idle" });
  }, [handleSyncOutcome, manager]);

  const handleResolveConflict = useCallback(
    (taskId: string, choice: "local" | "remote") => {
      const remaining = manager.resolveConflict(taskId, choice);
      setConflicts(remaining);
    },
    [manager],
  );

  const resolveAssignee = useCallback(
    (assigneeId: string) =>
      ASSIGNEE_NAMES.get(assigneeId) ?? assigneeId,
    [],
  );

  // Build tasks in their defined status order and preserve any orphaned tasks.
  const tasks = useMemo(() => {
    const ordered: Task[] = [];
    const seen = new Set<string>();

    for (const status of STATUS_ORDER) {
      for (const id of state.orderByStatus[status]) {
        const task = state.tasksById[id];

        if (task && !seen.has(id)) {
          seen.add(id);
          ordered.push(task);
        }
      }
    }

    for (const task of Object.values(state.tasksById)) {
      if (!seen.has(task.id)) {
        ordered.push(task);
      }
    }

    return ordered;
  }, [state.tasksById, state.orderByStatus]);

  // Global keyboard shortcuts.
  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      const hasModifier = event.ctrlKey || event.metaKey;

      if (!hasModifier || event.altKey) return;

      const key = event.key.toLowerCase();

      if (key === "k") {
        event.preventDefault();
        setIsCommandPaletteOpen((open) => !open);
        return;
      }

      if (
        isEditableEventTarget(event.target) ||
        (event.target instanceof HTMLElement &&
          event.target.closest("[role='dialog']"))
      ) {
        return;
      }

      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        store.undo();
        return;
      }

      if (
        (key === "z" && event.shiftKey) ||
        (key === "y" && !event.shiftKey)
      ) {
        event.preventDefault();
        store.redo();
      }
    }

    window.addEventListener("keydown", handleGlobalKeyDown);

    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, [store]);

  // Load saved views safely from local storage.
  const [savedViews, setSavedViews] = useState<SavedView[]>(() => {
    try {
      const storedViews = localStorage.getItem("collabspace-saved-views");

      if (!storedViews) return [];

      const parsed: unknown = JSON.parse(storedViews);

      if (!Array.isArray(parsed)) return [];

      return parsed.filter(
        (item): item is SavedView =>
          item !== null &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.name === "string" &&
          (item.viewMode === "kanban" || item.viewMode === "grid") &&
          (item.filter === null || isFilterAST(item.filter)) &&
          typeof item.createdAt === "string",
      );
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(
      "collabspace-saved-views",
      JSON.stringify(savedViews),
    );
  }, [savedViews]);

  // Restore view and filter state from the URL.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    const savedFilter = params.get("filter");

    const initialView: ViewMode =
      params.get("view") === "grid" ? "grid" : "kanban";

    let initialFilter: FilterAST | null = null;

    if (savedFilter) {
      try {
        const parsed: unknown = JSON.parse(savedFilter);

        if (isFilterAST(parsed)) initialFilter = parsed;
      } catch {
        initialFilter = null;
      }
    }

    skipNextUrlUpdate.current = true;

    store.setView(initialView);
    store.setFilters(initialFilter);
  }, [store]);

  function saveCurrentView(name: string) {
    const newView: SavedView = {
      id: crypto.randomUUID(),
      name,
      viewMode,
      filter: activeFilter,
      createdAt: new Date().toISOString(),
    };

    setSavedViews((previousViews) => [...previousViews, newView]);
  }

  function handleSaveView() {
    const name = window.prompt("Enter a name for this saved view:");

    if (!name || !name.trim()) return;

    saveCurrentView(name.trim());
  }

  function handleLoadView(savedView: SavedView) {
    store.setView(savedView.viewMode);
    store.setFilters(savedView.filter);
  }

  function handleDeleteView(id: string) {
    setSavedViews((previousViews) =>
      previousViews.filter((view) => view.id !== id),
    );
  }

  const filteredTasks = useMemo(() => {
    const filtered = filterTasks(tasks, activeFilter);
    const query = searchQuery.trim().toLowerCase();

    if (!query) return filtered;

    return filtered.filter((task) =>
      `${task.title} ${task.description ?? ""}`
        .toLowerCase()
        .includes(query),
    );
  }, [tasks, activeFilter, searchQuery]);

  // Keep the URL synchronized with the current view and filter.
  useEffect(() => {
    if (skipNextUrlUpdate.current) {
      skipNextUrlUpdate.current = false;
      return;
    }

    const params = new URLSearchParams();

    params.set("view", viewMode);

    if (activeFilter) {
      params.set("filter", JSON.stringify(activeFilter));
    }

    const newUrl = `${window.location.pathname}?${params.toString()}`;

    window.history.pushState(null, "", newUrl);
  }, [viewMode, activeFilter]);

  // Handle browser back/forward navigation.
  useEffect(() => {
    function handlePopState() {
      const params = new URLSearchParams(window.location.search);

      const savedView = params.get("view");
      const savedFilter = params.get("filter");

      skipNextUrlUpdate.current = true;

      store.setView(savedView === "grid" ? "grid" : "kanban");

      if (!savedFilter) {
        store.setFilters(null);
        return;
      }

      try {
        const parsed: unknown = JSON.parse(savedFilter);

        store.setFilters(isFilterAST(parsed) ? parsed : null);
      } catch {
        store.setFilters(null);
      }
    }

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [store]);

  // Move tasks while preserving their position within a Kanban column.
  function handleMoveTask(
    taskId: string,
    newStatus: TaskStatus,
    targetIndex?: number,
  ) {
    const task = store.getTask(taskId);

    if (!task) return;

    const currentState = store.getState();
    const targetOrder = currentState.orderByStatus[newStatus];

    const fromIndex = currentState.orderByStatus[task.status].indexOf(taskId);

    if (fromIndex === -1) return;

    let position: number;

    if (targetIndex === undefined) {
      position =
        task.status === newStatus
          ? Math.max(0, targetOrder.length - 1)
          : targetOrder.length;
    } else {
      const visibleInColumn = filteredTasks.filter(
        (item) => item.status === newStatus,
      );

      const clampedVisibleIndex = Math.max(
        0,
        Math.min(targetIndex, visibleInColumn.length),
      );

      if (task.status === newStatus) {
        const visibleSourceIndex = visibleInColumn.findIndex(
          (item) => item.id === taskId,
        );

        if (
          visibleSourceIndex !== -1 &&
          (clampedVisibleIndex === visibleSourceIndex ||
            clampedVisibleIndex === visibleSourceIndex + 1)
        ) {
          return;
        }
      }

      let rawTargetIndex: number;

      if (visibleInColumn.length === 0) {
        rawTargetIndex = targetOrder.length;
      } else if (clampedVisibleIndex >= visibleInColumn.length) {
        const lastVisible = visibleInColumn[visibleInColumn.length - 1];

        const lastVisibleIndex = targetOrder.indexOf(lastVisible.id);

        rawTargetIndex =
          lastVisibleIndex === -1
            ? targetOrder.length
            : lastVisibleIndex + 1;
      } else {
        const anchorTask = visibleInColumn[clampedVisibleIndex];

        const anchorIndex = targetOrder.indexOf(anchorTask.id);

        rawTargetIndex =
          anchorIndex === -1 ? targetOrder.length : anchorIndex;
      }

      if (task.status === newStatus) {
        if (
          rawTargetIndex === fromIndex ||
          rawTargetIndex === fromIndex + 1
        ) {
          return;
        }

        position =
          rawTargetIndex > fromIndex
            ? rawTargetIndex - 1
            : rawTargetIndex;
      } else {
        position = rawTargetIndex;
      }
    }

    if (task.status === newStatus && position === fromIndex) {
      return;
    }

    store.moveTask(taskId, newStatus, position);
  }

  function handleCreateTask() {
    setEditorState({ mode: "create", initialStatus: "todo" });
  }

  function handleCreateTaskInColumn(status: TaskStatus) {
    setEditorState({ mode: "create", initialStatus: status });
  }

  function handleEditTask(task: Task) {
    setEditorState({ mode: "edit", taskId: task.id });
  }

  function handleSaveTask(
    payload: TaskEditorSavePayload,
    existingTask: Task | null,
  ) {
    if (!existingTask) {
      store.createTask({
        title: payload.title,
        description: payload.description,
        status: payload.status,
        priority: payload.priority,
        assigneeId: payload.assigneeId,
        dueDate: payload.dueDate,
      });

      return;
    }

    const changes: TaskChanges = {};

    if (payload.title !== existingTask.title) {
      changes.title = payload.title;
    }

    if (payload.description !== existingTask.description) {
      changes.description = payload.description;
    }

    if (payload.status !== existingTask.status) {
      changes.status = payload.status;
    }

    if (payload.priority !== existingTask.priority) {
      changes.priority = payload.priority;
    }

    if (payload.assigneeId !== existingTask.assigneeId) {
      changes.assigneeId = payload.assigneeId;
    }

    if (payload.dueDate !== existingTask.dueDate) {
      changes.dueDate = payload.dueDate;
    }

    if (Object.keys(changes).length > 0) {
      store.updateTask(existingTask.id, changes);
    }
  }

  function handleDeleteTask(taskId: string) {
    store.deleteTask(taskId);
  }

  const editingTask =
    editorState?.mode === "edit"
      ? (state.tasksById[editorState.taskId] ?? null)
      : null;

  const isEditorOpen =
    editorState !== null &&
    (editorState.mode === "create" || editingTask !== null);

  function handleSetView(view: ViewMode) {
    store.setView(view);
  }

  function handleUndo() {
    store.undo();
  }

  function handleRedo() {
    store.redo();
  }

  const canUndo = store.canUndo;
  const canRedo = store.canRedo;

  const historyLabels = store.getHistoryLabels();

  const nextUndoLabel = historyLabels[historyLabels.length - 1];

  const undoTooltip = nextUndoLabel
    ? `Undo: ${nextUndoLabel} (Ctrl+Z)`
    : "Nothing to undo (Ctrl+Z)";

  const redoTooltip = canRedo
    ? `Redo (${store.redoSize} available) (Ctrl+Shift+Z)`
    : "Nothing to redo (Ctrl+Shift+Z)";

  return (
    <div className="workspace">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">C</div>
          <span>CollabSpace</span>
        </div>

        <button
          className="workspace-switcher"
          type="button"
          aria-expanded={workspaceMenuOpen}
          onClick={() => setWorkspaceMenuOpen((open) => !open)}
        >
          <div className="workspace-avatar">A</div>
          <div>
            <strong>Alpha Workspace</strong>
            <small>Free Plan</small>
          </div>
          <ChevronDown size={16} />
        </button>
        {workspaceMenuOpen && (
          <div className="saved-view-item" role="status" style={{ margin: "8px 12px", padding: 12 }}>
            <strong>Alpha Workspace</strong>
            <small>Current workspace · Free Plan</small>
            <button type="button" onClick={() => setWorkspaceMenuOpen(false)}>Close</button>
          </div>
        )}

        <p className="sidebar-label">WORKSPACE</p>

        <nav className="sidebar-nav">
          <a className="nav-item active" href="#board">
            <LayoutDashboard size={18} />
            <span>Kanban Board</span>
          </a>

          <button className={`nav-item ${viewMode === "grid" ? "active" : ""}`} type="button" onClick={() => handleSetView("grid")}>
            <Table2 size={18} />
            <span>Data Grid</span>
          </button>
        </nav>

        <div className="sidebar-bottom">
          <button className="nav-item" type="button" onClick={() => setSettingsOpen(true)}>
            <Settings size={18} />
            <span>Settings</span>
          </button>

          <div className="profile">
            <div className="profile-avatar">P</div>

            <div>
              <strong>Prem Pandey</strong>
              <small>Team Lead</small>
            </div>
          </div>
        </div>
      </aside>

      {notificationsOpen && (
        <div role="status" className="saved-views-section" style={{ position: "fixed", right: 24, top: 64, zIndex: 1000, background: "var(--surface, white)", padding: 16, border: "1px solid var(--border, #ddd)", borderRadius: 12, boxShadow: "0 8px 28px rgba(0,0,0,.12)" }}>
          <strong>Notifications</strong>
          <p>No new notifications.</p>
          <button type="button" onClick={() => setNotificationsOpen(false)}>Close</button>
        </div>
      )}

      {profileOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="profile-title" className="command-palette-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setProfileOpen(false); }}>
          <div className="command-palette profile-dialog">
            <div className="command-menu-heading"><strong id="profile-title">Your Profile</strong></div>
            <div className="profile-detail-avatar">P</div>
            <h2>Prem Pandey</h2>
            <p className="profile-detail-role">Team Lead · Alpha Workspace</p>
            <p className="settings-note">Your current workspace profile.</p>
            <button type="button" className="primary-button" onClick={() => setProfileOpen(false)}>Done</button>
          </div>
        </div>
      )}

      {settingsOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="settings-title" className="command-palette-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false); }}>
          <div className="command-palette">
            <div className="command-menu-heading"><strong id="settings-title">Workspace Settings</strong></div>
            <p>Workspace: Alpha Workspace · Free Plan</p>
            <div className="settings-option">
              <label htmlFor="workspace-theme">Appearance</label>
              <select id="workspace-theme" value={theme} onChange={(event) => setTheme(event.target.value as "light" | "dark")}>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
            <div className="settings-option">
              <label htmlFor="workspace-compact">Compact mode</label>
              <input id="workspace-compact" type="checkbox" checked={compactMode} onChange={(event) => setCompactMode(event.target.checked)} />
              <small>Reduce spacing in workspace panels and task cards.</small>
            </div>
            <div className="settings-option">
              <label htmlFor="workspace-notifications">Notifications</label>
              <input id="workspace-notifications" type="checkbox" checked={notificationsEnabled} onChange={(event) => setNotificationsEnabled(event.target.checked)} />
              <small>Show the notifications control in the top bar.</small>
            </div>
            <p className="settings-note">Preferences are saved in this browser. Workspace data is stored locally and synchronized by the workspace engine.</p>
            <button type="button" className="primary-button" onClick={() => setSettingsOpen(false)}>Done</button>
          </div>
        </div>
      )}

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> <strong>Kanban Board</strong>
          </div>

          <div className="topbar-actions">
            <div
              className="topbar-status-group"
              aria-label="Workspace connectivity and sync status"
            >
              <span
                className={`connectivity-pill ${
                  online ? "is-online" : "is-offline"
                }`}
              >
                {online ? <Wifi size={14} /> : <WifiOff size={14} />}
                <span>{online ? "Online" : "Offline"}</span>
              </span>

              <span
                className={`sync-pill sync-pill-${state.sync.status}`}
                data-testid="topbar-sync-status"
              >
                {SYNC_STATUS_LABELS[state.sync.status]}
                {state.sync.pendingTaskIds.length > 0
                  ? ` (${state.sync.pendingTaskIds.length})`
                  : ""}
              </span>
            </div>

            <button
              type="button"
              className="icon-button"
              aria-label="Search tasks"
              title="Focus task search"
              onClick={() => {
                searchInputRef.current?.focus();
                document.querySelector(".board-toolbar")?.scrollIntoView({ behavior: "smooth", block: "center" });
              }}
            >
              <Search size={19} />
            </button>

            {notificationsEnabled && (
              <button
                type="button"
                className="icon-button"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((open) => !open)}
              >
                <Bell size={19} />
              </button>
            )}

            <div className="profile-menu-anchor">
              <button
                type="button"
                className="topbar-avatar"
                aria-label="Open profile menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((open) => !open)}
              >
                P
              </button>
              {profileMenuOpen && (
                <div className="profile-quick-menu" role="menu">
                  <div className="profile-quick-heading">
                    <strong>Prem Pandey</strong>
                    <small>Team Lead</small>
                  </div>
                  <button type="button" role="menuitem" onClick={() => {
                    setProfileMenuOpen(false);
                    setProfileOpen(true);
                  }}>View profile</button>
                  <button type="button" role="menuitem" onClick={() => {
                    setProfileMenuOpen(false);
                    setSettingsOpen(true);
                  }}>Settings</button>
                </div>
              )}
            </div>
          </div>
        </header>

        <section
          className="board-section"
          id="board"
          data-view={viewMode}
        >
          <div className="board-heading">
            <div>
              <p className="eyebrow">PROJECT MANAGEMENT</p>
              <h1>Team Workspace</h1>
              <p className="subtitle">
                Manage your team's tasks and track progress.
              </p>
            </div>

            <button
              className="primary-button"
              type="button"
              onClick={handleCreateTask}
            >
              <Plus size={18} />
              Add Task
            </button>
          </div>

          {!online && (
            <p className="workspace-offline-banner" role="status">
              Offline mode active. Changes are saved locally to IndexedDB and
              queued until you are back online.
            </p>
          )}

          <div className="workspace-sync-container">
            <SyncPanel
              store={store}
              manager={manager}
              remote={remote}
              online={online}
              onToggleOnline={handleToggleOnline}
              onSync={runSync}
              onRollback={handleRollback}
            />

            {online && retryNotice !== null && (
              <p className="sync-retry-notice" aria-live="polite">
                {retryNotice}
              </p>
            )}
          </div>

          <div className="board-toolbar">
            <div className="board-tabs">
              <button
                type="button"
                className={`tab ${viewMode === "kanban" ? "active" : ""}`}
                onClick={() => handleSetView("kanban")}
              >
                Board View
              </button>

              <button
                type="button"
                className={`tab ${viewMode === "grid" ? "active" : ""}`}
                onClick={() => handleSetView("grid")}
              >
                Table View
              </button>
            </div>

            <div className="board-toolbar-actions">
              <div
                className="history-controls"
                role="group"
                aria-label="History controls"
              >
                <button
                  type="button"
                  className="filter-button history-button"
                  disabled={!canUndo}
                  title={undoTooltip}
                  onClick={handleUndo}
                >
                  <Undo2 size={15} />
                  <span>Undo</span>
                </button>

                <button
                  type="button"
                  className="filter-button history-button"
                  disabled={!canRedo}
                  title={redoTooltip}
                  onClick={handleRedo}
                >
                  <Redo2 size={15} />
                  <span>Redo</span>
                </button>
              </div>

              <input
                ref={searchInputRef}
                type="search"
                className="tw-search"
                placeholder="Search tasks..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                aria-label="Search tasks"
              />

              <button
                type="button"
                className="filter-button"
                onClick={handleSaveView}
              >
                Save Current View
              </button>
            </div>
          </div>

          <FilterBuilder onApply={(filter) => store.setFilters(filter)} />

          <div className="saved-views-section">
            <h3>Saved Views</h3>

            {savedViews.length === 0 ? (
              <p>No saved views yet. Save your current view to get started.</p>
            ) : (
              <div className="saved-views-list">
                {savedViews.map((savedView) => (
                  <div className="saved-view-item" key={savedView.id}>
                    <div>
                      <strong>{savedView.name}</strong>
                      <small>
                        {savedView.viewMode === "kanban"
                          ? "Board View"
                          : "Table View"}
                      </small>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleLoadView(savedView)}
                    >
                      Load
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteView(savedView.id)}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {viewMode === "kanban" ? (
            <KanbanBoard
              tasks={filteredTasks}
              onMoveTask={handleMoveTask}
              onCreateTask={handleCreateTaskInColumn}
              onEditTask={handleEditTask}
              resolveAssignee={resolveAssignee}
            />
          ) : (
            <div className="task-grid-container" id="grid">
              <TaskWorkspaceGrid
                store={store}
                filter={activeFilter}
                searchQuery={searchQuery}
                resolveAssignee={resolveAssignee}
                onRowClick={handleEditTask}
                height={560}
              />
            </div>
          )}
        </section>
      </main>

      <div className="workspace-sync-container">
        <ConflictModal
          conflicts={conflicts}
          resolveAssignee={resolveAssignee}
          onResolve={handleResolveConflict}
        />
      </div>

      <TaskEditorModal
        isOpen={isEditorOpen}
        task={editingTask}
        initialStatus={
          editorState?.mode === "create" ? editorState.initialStatus : "todo"
        }
        assignees={WORKSPACE_ASSIGNEES}
        onClose={() => setEditorState(null)}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
      />

      {isCommandPaletteOpen && (
        <CommandPalette
          onClose={() => setIsCommandPaletteOpen(false)}
          onCreateTask={handleCreateTask}
          onSetView={handleSetView}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={canUndo}
          canRedo={canRedo}
        />
      )}
    </div>
  );
}

export default App;
