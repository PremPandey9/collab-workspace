import { useEffect, useRef, useState } from "react";
import {
  Search,
  Plus,
  LayoutGrid,
  Columns3,
  X,
} from "lucide-react";

interface CommandPaletteProps {
  onClose: () => void;
  onCreateTask: () => void;
  onSetView: (view: "grid" | "kanban") => void;
}

function CommandPalette({
  onClose,
  onCreateTask,
  onSetView,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const commands = [
    {
        id: "create-task",
        label: "Create a new task",
        description: "Add a task to your workspace",
        keywords: "add new task create",
        icon: <Plus size={18} />,
        action: onCreateTask,
    },
    {
        id: "kanban-view",
        label: "Switch to Kanban view",
        description: "View tasks as a Kanban board",
        keywords: "board columns kanban",
        icon: <Columns3 size={18} />,
        action: () => onSetView("kanban"),
    },
    {
        id: "grid-view",
        label: "Switch to Grid view",
        description: "View tasks in a data grid",
        keywords: "table grid rows",
        icon: <LayoutGrid size={18} />,
        action: () => onSetView("grid"),
    },
    ];
    const filteredCommands = commands.filter((command) => {
    const searchText =
        `${command.label} ${command.description} ${command.keywords}`.toLowerCase();

    return query
        .toLowerCase()
        .split(" ")
        .every((word) => searchText.includes(word));
    });

    // PASTE THE KEYBOARD NAVIGATION CODE HERE
    useEffect(() => {
    setSelectedIndex(0);
    }, [query]);

    useEffect(() => {
        inputRef.current?.focus();
    }, []);


    function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
        event.preventDefault();
        setSelectedIndex((current) =>
        filteredCommands.length === 0
            ? 0
            : (current + 1) % filteredCommands.length
        );
    }

    if (event.key === "ArrowUp") {
        event.preventDefault();
        setSelectedIndex((current) =>
        filteredCommands.length === 0
            ? 0
            : (current - 1 + filteredCommands.length) %
            filteredCommands.length
        );
    }

    if (event.key === "Enter" && filteredCommands.length > 0) {
        event.preventDefault();
        filteredCommands[selectedIndex].action();
        onClose();
    }

    if (event.key === "Escape") {
        onClose();
    }
    }


  return (
    <div className="command-palette-overlay">
      <div className="command-palette">
        <div className="command-search">
          <Search size={20} />
          <input
            ref={inputRef}
            type="text"
            placeholder="Search commands..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="command-list">
        {filteredCommands.length === 0 ? (
            <p className="command-empty">No commands found.</p>
        ) : (
            filteredCommands.map((command, index) => (
            <button
                key={command.id}
                type="button"
                className={`command-item ${
                selectedIndex === index ? "selected" : ""
                }`}
                onClick={() => {
                  command.action();
                  onClose();
                }}
            >
                <span className="command-icon">{command.icon}</span>

                <span className="command-details">
                <strong>{command.label}</strong>
                <small>{command.description}</small>
                </span>
            </button>
            ))
        )}
        </div>

        <div className="command-footer">
          <span>↑↓ Navigate</span>
          <span>↵ Select</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}

export default CommandPalette;