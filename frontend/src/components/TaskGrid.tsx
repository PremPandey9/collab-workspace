
import { useState } from "react";
import { Search } from "lucide-react";
import type { Task } from "../../../src/types/workspace";

interface TaskGridProps {
  tasks: Task[];
}

function TaskGrid({ tasks }: TaskGridProps) {
  // 1. State declarations must come first
  const [sortField, setSortField] = useState<keyof Task>("title");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [searchQuery, setSearchQuery] = useState("");

  // 2. Filter tasks
  const filteredTasks = tasks.filter((task) => {
    const query = searchQuery.toLowerCase().trim();

    return (
      task.title.toLowerCase().includes(query) ||
      task.status.toLowerCase().includes(query) ||
      task.priority.toLowerCase().includes(query) ||
      (task.assigneeId ?? "").toLowerCase().includes(query)
    );
  });

  // 3. Sort filtered tasks
  const sortedTasks = [...filteredTasks].sort((a, b) => {
    const valueA = String(a[sortField] ?? "").toLowerCase();
    const valueB = String(b[sortField] ?? "").toLowerCase();

    const result = valueA.localeCompare(valueB, undefined, {
      numeric: true,
      sensitivity: "base",
    });

    return sortDirection === "asc" ? result : -result;
  });

  // 4. Handle sorting
  function handleSort(field: keyof Task) {
    if (sortField === field) {
      setSortDirection((current) =>
        current === "asc" ? "desc" : "asc"
      );
      return;
    }

    setSortField(field);
    setSortDirection("asc");
  }

  // 5. Sort column labels
  function sortLabel(field: keyof Task, label: string) {
    return (
      <button
        type="button"
        className="grid-sort-button"
        onClick={() => handleSort(field)}
      >
        {label}
        {sortField === field && (
          <span>{sortDirection === "asc" ? " ↑" : " ↓"}</span>
        )}
      </button>
    );
  }

  // 6. Render Grid
  return (
    <div className="task-grid-container">
      <div className="grid-search">
        <Search size={18} />
        <input
          type="text"
          placeholder="Search tasks..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
        />
      </div>

      <table className="task-grid">
        <thead>
          <tr>
            <th>{sortLabel("title", "Task")}</th>
            <th>{sortLabel("status", "Status")}</th>
            <th>{sortLabel("priority", "Priority")}</th>
            <th>{sortLabel("assigneeId", "Assignee")}</th>
            <th>{sortLabel("dueDate", "Due Date")}</th>
          </tr>
        </thead>

        <tbody>
          {sortedTasks.length === 0 ? (
            <tr>
              <td colSpan={5}>
                {searchQuery.trim()
                  ? "No tasks match your search."
                  : "No tasks available."}
              </td>
            </tr>
          ) : (
            sortedTasks.map((task) => (
              <tr key={task.id}>
                <td className="grid-task-title">{task.title}</td>
                <td>
                  <span className={`grid-status ${task.status}`}>
                    {task.status}
                  </span>
                </td>
                <td>
                  <span className={`grid-priority ${task.priority}`}>
                    {task.priority}
                  </span>
                </td>
                <td>{task.assigneeId ?? "Unassigned"}</td>
                <td>{task.dueDate ?? "No due date"}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export default TaskGrid;
