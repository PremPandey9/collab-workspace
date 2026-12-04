
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Columns3,
  LayoutGrid,
  Plus,
  Redo2,
  Search,
  Undo2,
  X,
} from "lucide-react";

interface CommandPaletteProps {
  onClose: () => void;
  onCreateTask: () => void;
  onSetView: (view: "grid" | "kanban") => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

type View = "root" | "create" | "views" | "history";

interface PaletteCommand {
  id: string;
  label: string;
  description: string;
  keywords: string;
  icon: typeof Plus;
  action: () => void;
  disabled?: boolean;
}

export default function CommandPalette({
  onClose,
  onCreateTask,
  onSetView,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>("root");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const navigateTo = (nextView: View) => {
    setView(nextView);
    setSelectedIndex(0);
  };

  const menus: Record<View, PaletteCommand[]> = useMemo(
    () => ({
      root: [
        {
          id: "create",
          label: "Create",
          description: "Create a new workspace item",
          keywords: "new task add",
          icon: Plus,
          action: () => navigateTo("create"),
        },
        {
          id: "views",
          label: "Change View",
          description: "Switch between Grid and Kanban",
          keywords: "grid kanban layout",
          icon: LayoutGrid,
          action: () => navigateTo("views"),
        },
        {
          id: "history",
          label: "History",
          description: "Undo or redo recent changes",
          keywords: "undo redo",
          icon: Undo2,
          action: () => navigateTo("history"),
        },
      ],
      create: [
        {
          id: "new-task",
          label: "New Task",
          description: "Create a new task",
          keywords: "create add task",
          icon: Plus,
          action: onCreateTask,
        },
      ],
      views: [
        {
          id: "kanban",
          label: "Kanban View",
          description: "Switch to the Kanban board",
          keywords: "columns board",
          icon: Columns3,
          action: () => onSetView("kanban"),
        },
        {
          id: "grid",
          label: "Grid View",
          description: "Switch to the Data Grid",
          keywords: "table rows",
          icon: LayoutGrid,
          action: () => onSetView("grid"),
        },
      ],
      history: [
        {
          id: "undo",
          label: "Undo last action",
          description: "Reverse the most recent change",
          keywords: "undo back",
          icon: Undo2,
          action: () => onUndo?.(),
          disabled: !onUndo || !canUndo,
        },
        {
          id: "redo",
          label: "Redo last undone action",
          description: "Restore the undone change",
          keywords: "redo forward",
          icon: Redo2,
          action: () => onRedo?.(),
          disabled: !onRedo || !canRedo,
        },
      ],
    }),
    [
      onCreateTask,
      onSetView,
      onUndo,
      onRedo,
      canUndo,
      canRedo,
    ],
  );

  const allCommands = Object.values(menus).flat();

  const filteredCommands = useMemo(() => {
    const activeCommands = query.trim()
      ? allCommands
      : view === "root"
        ? [...menus.root, ...menus.history]
        : menus[view];

    if (!query.trim()) return activeCommands;

    const normalizedQuery = query.toLowerCase().trim();

    return activeCommands.filter((command) =>
      `${command.label} ${command.description} ${command.keywords}`
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [query, view, menus, allCommands]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const goBack = () => {
    navigateTo("root");
    setQuery("");
  };

  const executeCommand = (command: PaletteCommand) => {
    if (command.disabled) return;

    const isMenu = ["create", "views", "history"].includes(command.id);

    if (isMenu) {
      command.action();
      return;
    }

    command.action();
    onClose();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((current) =>
        filteredCommands.length
          ? (current + 1) % filteredCommands.length
          : 0,
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((current) =>
        filteredCommands.length
          ? (current - 1 + filteredCommands.length) %
            filteredCommands.length
          : 0,
      );
    } else if (event.key === "ArrowRight" || event.key === "Enter") {
      if (filteredCommands[selectedIndex]) {
        event.preventDefault();
        executeCommand(filteredCommands[selectedIndex]);
      }
    } else if (event.key === "ArrowLeft" && view !== "root") {
      event.preventDefault();
      goBack();
    } else if (event.key === "Escape") {
      event.preventDefault();

      if (view !== "root") {
        goBack();
      } else {
        onClose();
      }
    }
  };

  const titles: Record<View, string> = {
    root: "Command Palette",
    create: "Create",
    views: "Change View",
    history: "History",
  };

  return (
    <div
      className="command-palette-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
      >
        <div className="command-search">
          <Search size={18} />
          <input
            ref={inputRef}
            type="text"
            placeholder="Search commands..."
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            aria-label="Search commands"
          />
          <button
            type="button"
            className="command-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="command-menu-heading">
          {view !== "root" && (
            <button
              type="button"
              className="command-back"
              onClick={goBack}
              aria-label="Back to commands"
            >
              <ArrowLeft size={15} />
              Back
            </button>
          )}
          <span>{query.trim() ? "Search Results" : titles[view]}</span>
        </div>

        <div className="command-list" role="listbox" aria-label="Commands">
          {filteredCommands.length === 0 ? (
            <div className="command-empty">No commands found</div>
          ) : (
            filteredCommands.map((command, index) => {
              const Icon = command.icon;
              const isMenu = ["create", "views", "history"].includes(
                command.id,
              );

              return (
                <button
                  key={command.id}
                  type="button"
                  role="option"
                  aria-selected={selectedIndex === index}
                  className={`command-item ${
                    selectedIndex === index ? "selected" : ""
                  }`}
                  disabled={command.disabled}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => executeCommand(command)}
                >
                  <Icon size={17} className="command-icon" />
                  <span className="command-item-content">
                    <span className="command-label">{command.label}</span>
                    <span className="command-description">
                      {command.description}
                    </span>
                  </span>
                  {isMenu && (
                    <ArrowRight size={16} className="command-arrow" />
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="command-footer">
          <span>↑↓ Navigate</span>
          <span>↵ Select / Open</span>
          <span>← Back</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}
