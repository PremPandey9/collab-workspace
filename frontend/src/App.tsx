import FilterBuilder from "./components/FilterBuilder";
import TaskGrid from "./components/TaskGrid";
import CommandPalette from "./components/CommandPalette";
import { useEffect, useRef, useState } from "react";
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

import { filterTasks } from "./utils/filterTasks";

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
  const initialTasks: Task[] = [
  {
    id: "1",
    title: "Design workspace dashboard",
    description: "Create the initial dashboard layout",
    status: "todo",
    priority: "high",
    assigneeId: null,
    dueDate: null,
    tags: ["Design", "UI"],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: "2",
    title: "Build Kanban components",
    description: "Create reusable board components",
    status: "todo",
    priority: "medium",
    assigneeId: null,
    dueDate: null,
    tags: ["React"],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: "3",
    title: "Implement task management",
    description: "Add task creation and editing",
    status: "in-progress",
    priority: "urgent",
    assigneeId: null,
    dueDate: null,
    tags: ["Development"],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: "4",
    title: "Review application design",
    description: "Review the workspace UI",
    status: "review",
    priority: "low",
    assigneeId: null,
    dueDate: null,
    tags: ["Review"],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: "5",
    title: "Prepare project documentation",
    description: "Document the application architecture",
    status: "done",
    priority: "medium",
    assigneeId: null,
    dueDate: null,
    tags: ["Documentation"],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

function App() {
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const skipNextUrlUpdate = useRef(false);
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
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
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
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("view") === "grid" ? "grid" : "kanban";
  });

  useEffect(() => {
    localStorage.setItem(
      "collabspace-saved-views",
      JSON.stringify(savedViews)
    );
  }, [savedViews]);

  const [activeFilter, setActiveFilter] = useState<FilterAST | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const savedFilter = params.get("filter");

    if (!savedFilter) return null;

    try {
      const parsed: unknown = JSON.parse(savedFilter);
      return isFilterAST(parsed) ? parsed : null;
    } catch {
      return null;
    }
  });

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
    setViewMode(savedView.viewMode);
    setActiveFilter(savedView.filter);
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

      setViewMode(savedView === "grid" ? "grid" : "kanban");

      if (!savedFilter) {
        setActiveFilter(null);
        return;
      }

      try {
        const parsed: unknown = JSON.parse(savedFilter);
        setActiveFilter(isFilterAST(parsed) ? parsed : null);
      } catch {
        setActiveFilter(null);
      }
    }

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);
  function handleMoveTask(taskId: string, newStatus: TaskStatus) {
    setTasks((currentTasks) =>
      currentTasks.map((task) =>
        task.id === taskId
          ? {
              ...task,
              status: newStatus,
              updatedAt: new Date().toISOString(),
            }
          : task
      )
    );
  }

  function handleCreateTask() {
    const title = window.prompt("Enter the new task title:");

    if (!title || !title.trim()) return;

    const now = new Date().toISOString();

    const newTask: Task = {
      id: crypto.randomUUID(),
      title: title.trim(),
      description: "",
      status: "todo",
      priority: "medium",
      assigneeId: null,
      dueDate: null,
      tags: [],
      createdAt: now,
      updatedAt: now,
    };
    setTasks((currentTasks) => [...currentTasks, newTask]);
    }

    function handleSetView(view: ViewMode) {
      setViewMode(view);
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

            <button className="primary-button">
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
          <FilterBuilder onApply={setActiveFilter} />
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
            <TaskGrid tasks={filteredTasks} />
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
