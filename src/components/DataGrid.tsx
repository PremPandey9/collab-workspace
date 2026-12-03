import { useMemo, useState, type CSSProperties } from "react";
import type { Task, TaskPriority, TaskStatus } from "../types/workspace";
import "./dataGrid.css";

export interface DataGridProps {
  tasks: readonly Task[];
  height?: number;
  rowHeight?: number;
  overscan?: number;
  resolveAssignee?: (assigneeId: string) => string;
  onRowClick?: (task: Task) => void;
}

const COLUMNS = [
  { key: "title", label: "Task Title" },
  { key: "status", label: "Status" },
  { key: "priority", label: "Priority" },
  { key: "assignee", label: "Assignee" },
  { key: "dueDate", label: "Due Date" },
  { key: "updatedAt", label: "Last Updated" },
] as const;

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  "in-progress": "In progress",
  review: "Review",
  done: "Done",
};

const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : DATE_FORMAT.format(date);
}

function isOverdue(task: Task): boolean {
  if (!task.dueDate || task.status === "done") return false;
  const due = new Date(task.dueDate);
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() < Date.now();
}

export default function DataGrid({
  tasks,
  height = 480,
  rowHeight = 44,
  overscan = 4,
  resolveAssignee,
  onRowClick,
}: DataGridProps) {
  const [scrollTop, setScrollTop] = useState(0);

  const safeRowHeight = Math.max(24, rowHeight);
  const safeHeight = Math.max(safeRowHeight, height);
  const safeOverscan = Math.max(0, Math.floor(overscan));

  const totalHeight = tasks.length * safeRowHeight;
  const maxScrollTop = Math.max(0, totalHeight - safeHeight);
  const effectiveScrollTop = Math.min(Math.max(0, scrollTop), maxScrollTop);

  const visibleCount = Math.ceil(safeHeight / safeRowHeight);
  const firstVisible = Math.floor(effectiveScrollTop / safeRowHeight);
  const startIndex = Math.max(0, firstVisible - safeOverscan);
  const endIndex = Math.min(
    tasks.length,
    firstVisible + visibleCount + safeOverscan,
  );

  const visibleTasks = useMemo(
    () => tasks.slice(startIndex, endIndex),
    [tasks, startIndex, endIndex],
  );

  return (
    <div
      className="dg"
      role="table"
      aria-label="Workspace tasks"
      aria-rowcount={tasks.length + 1}
      aria-colcount={COLUMNS.length}
    >
      <div className="dg-header dg-grid" role="row" aria-rowindex={1}>
        {COLUMNS.map((column) => (
          <div
            key={column.key}
            role="columnheader"
            className={`dg-cell dg-header-cell dg-col-${column.key}`}
          >
            {column.label}
          </div>
        ))}
      </div>

      <div
        className="dg-scroll"
        role="rowgroup"
        style={{ height: safeHeight }}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        data-testid="data-grid-scroll"
      >
        {tasks.length === 0 ? (
          <div className="dg-empty">No tasks to display.</div>
        ) : (
          <div className="dg-canvas" style={{ height: totalHeight }}>
            {visibleTasks.map((task, offset) => {
              const index = startIndex + offset;
              const rowStyle: CSSProperties = {
                height: safeRowHeight,
                transform: `translateY(${index * safeRowHeight}px)`,
              };
              const assignee = task.assigneeId
                ? resolveAssignee?.(task.assigneeId) ?? task.assigneeId
                : "Unassigned";
              const overdue = isOverdue(task);

              return (
                <div
                  key={task.id}
                  className={`dg-row dg-grid${onRowClick ? " dg-row-clickable" : ""}`}
                  style={rowStyle}
                  role="row"
                  aria-rowindex={index + 2}
                  data-testid="data-grid-row"
                  data-index={index}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick ? () => onRowClick(task) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onRowClick(task);
                          }
                        }
                      : undefined
                  }
                >
                  <div className="dg-cell dg-col-title dg-title" role="cell">
                    <span title={task.title}>{task.title}</span>
                  </div>

                  <div className="dg-cell dg-col-status" role="cell">
                    <span className={`dg-badge dg-status-${task.status}`}>
                      {STATUS_LABELS[task.status]}
                    </span>
                  </div>

                  <div className="dg-cell dg-col-priority" role="cell">
                    <span className={`dg-badge dg-priority-${task.priority}`}>
                      {PRIORITY_LABELS[task.priority]}
                    </span>
                  </div>

                  <div
                    className={`dg-cell dg-col-assignee${task.assigneeId ? "" : " dg-muted"}`}
                    role="cell"
                    title={assignee}
                  >
                    {assignee}
                  </div>

                  <div
                    className={`dg-cell dg-col-dueDate${overdue ? " dg-overdue" : ""}${task.dueDate ? "" : " dg-muted"}`}
                    role="cell"
                    title={task.dueDate ?? "No due date"}
                  >
                    {formatDate(task.dueDate)}
                  </div>

                  <div
                    className="dg-cell dg-col-updatedAt dg-muted"
                    role="cell"
                    title={task.updatedAt}
                  >
                    {formatDate(task.updatedAt)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="dg-footer">
        <span>
          {tasks.length === 0
            ? "No tasks"
            : `Showing ${startIndex + 1}–${Math.min(endIndex, tasks.length)} of ${tasks.length}`}
        </span>
        <span className="dg-footer-note">
          {visibleTasks.length} rows rendered · virtualized
        </span>
      </div>
    </div>
  );
}
