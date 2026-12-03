import FilterBuilder from "./components/FilterBuilder";
import TaskGrid from "./components/TaskGrid";
import CommandPalette from "./components/CommandPalette";
import { useEffect, useState } from "react";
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
  const [viewMode, setViewMode] = useState<ViewMode>("kanban");

  const [activeFilter, setActiveFilter] = useState<FilterAST | null>(null);

  const filteredTasks = filterTasks(tasks, activeFilter);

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
              <button className="tab active">Board View</button>
              <button className="tab">Table View</button>
            </div>

            <button className="filter-button">
              <Search size={16} />
              Search tasks
            </button>
          </div>
          <FilterBuilder onApply={setActiveFilter} />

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
