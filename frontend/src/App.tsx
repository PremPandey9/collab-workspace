import FilterBuilder from "./components/FilterBuilder";
import TaskWorkspaceGrid from "../../src/components/TaskWorkspaceGrid";
import CommandPalette from "./components/CommandPalette";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  Table2,
  Settings,
  Search,
  Plus,
  Bell,
  ChevronDown,
} from "lucide-react";

import KanbanBoard from "./components/KanbanBoard";
import "./App.css";

import type {
  Task,
  TaskStatus,
  ViewMode,
  FilterAST,
} from "../../src/types/workspace";

import { useWorkspace, useWorkspaceStore } from "../../src/store/context";
import { filterTasks } from "../../src/filters/evaluateFilter";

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
        String(node.field)
      ) &&
      ["equals", "not-equals", "contains", "less-than", "greater-than"].includes(
        String(node.operator)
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

function App() {
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const skipNextUrlUpdate = useRef(false);
  const store = useWorkspaceStore();
  const state = useWorkspace();
  const viewMode = state.view;
  const activeFilter = state.filters;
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
      if (!seen.has(task.id)) ordered.push(task);
    }

    return ordered;
  }, [state.tasksById, state.orderByStatus]);
  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsCommandPaletteOpen((open) => !open);
      }
    }

    window.addEventListener("keydown", handleGlobalKeyDown);

    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, []);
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
          typeof item.createdAt === "string"
      );
    } catch {
      return [];
    }
  });
  useEffect(() => {
    localStorage.setItem(
      "collabspace-saved-views",
      JSON.stringify(savedViews)
    );
  }, [savedViews]);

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
      previousViews.filter((view) => view.id !== id)
    );
  }

  const filteredTasks = filterTasks(tasks, activeFilter);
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

  function handleMoveTask(taskId: string, newStatus: TaskStatus) {
    const task = store.getTask(taskId);

    if (!task || task.status === newStatus) return;

    const position = store.getState().orderByStatus[newStatus].length;
    store.moveTask(taskId, newStatus, position);
  }

  function handleCreateTask() {
    const title = window.prompt("Enter the new task title:");

    if (!title || !title.trim()) return;

    store.createTask({ title: title.trim() });
  }

  function handleSetView(view: ViewMode) {
    store.setView(view);
  }

  return (
    <div className="workspace">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">C</div>
          <span>CollabSpace</span>
        </div>

        <div className="workspace-switcher">
          <div className="workspace-avatar">A</div>
          <div>
            <strong>Alpha Workspace</strong>
            <small>Free Plan</small>
          </div>
          <ChevronDown size={16} />
        </div>

        <p className="sidebar-label">WORKSPACE</p>

        <nav className="sidebar-nav">
          <a className="nav-item active" href="#board">
            <LayoutDashboard size={18} />
            <span>Kanban Board</span>
          </a>

          <a className="nav-item" href="#grid">
            <Table2 size={18} />
            <span>Data Grid</span>
          </a>
        </nav>

        <div className="sidebar-bottom">
          <a className="nav-item" href="#settings">
            <Settings size={18} />
            <span>Settings</span>
          </a>

          <div className="profile">
            <div className="profile-avatar">P</div>
            <div>
              <strong>Prem Pandey</strong>
              <small>Team Lead</small>
            </div>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> <strong>Kanban Board</strong>
          </div>

          <div className="topbar-actions">
            <button className="icon-button" aria-label="Search">
              <Search size={19} />
            </button>

            <button className="icon-button" aria-label="Notifications">
              <Bell size={19} />
            </button>

            <div className="topbar-avatar">P</div>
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

          <div className="board-toolbar">
            <div className="board-tabs">
              <button
                className={`tab ${viewMode === "kanban" ? "active" : ""}`}
                onClick={() => handleSetView("kanban")}
              >
                Board View
              </button>

              <button
                className={`tab ${viewMode === "grid" ? "active" : ""}`}
                onClick={() => handleSetView("grid")}
              >
                Table View
              </button>
            </div>
            <button className="filter-button">
              <Search size={16} />
              Search tasks
            </button>
            <button className="filter-button" onClick={handleSaveView}>
              Save Current View
            </button>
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
                        {savedView.viewMode === "kanban" ? "Board View" : "Table View"}
                      </small>
                    </div>

                    <button onClick={() => handleLoadView(savedView)}>
                      Load
                    </button>

                    <button onClick={() => handleDeleteView(savedView.id)}>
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
            />
          ) : (
            <div className="task-grid-container">
              <TaskWorkspaceGrid
                store={store}
                filter={activeFilter}
                height={560}
              />
            </div>
          )}
        </section>
        </main>

          {isCommandPaletteOpen && (
          <CommandPalette
            onClose={() => setIsCommandPaletteOpen(false)}
            onCreateTask={handleCreateTask}
            onSetView={handleSetView}
          />
        )}
      </div>
  );
}

export default App;
