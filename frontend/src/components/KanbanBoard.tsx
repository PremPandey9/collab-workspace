import VirtualizedTaskList from "./VirtualizedTaskList";
import { useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import {
  Circle,
  Clock,
  CheckCircle2,
  MoreHorizontal,
  Plus,
} from "lucide-react";

import type { Task, TaskStatus } from "../../../src/types/workspace";

interface KanbanBoardProps {
  tasks: Task[];
  onMoveTask: (taskId: string, status: TaskStatus, targetIndex?: number) => void;
  onCreateTask: (status: TaskStatus) => void;
  onEditTask?: (task: Task) => void;
  resolveAssignee?: (assigneeId: string) => string;
}

const DRAG_THRESHOLD_PX = 5;

interface PointerDragSession {
  taskId: string;
  sourceStatus: TaskStatus;
  sourceIndex: number;
  startX: number;
  startY: number;
  isDragging: boolean;
}

interface DropTarget {
  status: TaskStatus;
  index: number;
}

interface KeyboardDragState {
  taskId: string;
  sourceStatus: TaskStatus;
  sourceIndex: number;
  status: TaskStatus;
  index: number;
}

const columns: {
  status: TaskStatus;
  title: string;
  color: string;
}[] = [
  { status: "todo", title: "To Do", color: "gray" },
  { status: "in-progress", title: "In Progress", color: "blue" },
  { status: "review", title: "Review", color: "purple" },
  { status: "done", title: "Done", color: "green" },
];

function isValidStatus(value: string | undefined): value is TaskStatus {
  return columns.some((column) => column.status === value);
}

function isNoOpDrop(
  sourceStatus: TaskStatus,
  sourceIndex: number,
  targetStatus: TaskStatus,
  targetIndex: number,
): boolean {
  return (
    sourceStatus === targetStatus &&
    (targetIndex === sourceIndex || targetIndex === sourceIndex + 1)
  );
}

const CARD_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

function formatCardDate(task: Task): string {
  if (task.dueDate) {
    const date = new Date(task.dueDate);
    if (!Number.isNaN(date.getTime())) {
      return CARD_DATE_FORMAT.format(date);
    }
    return task.dueDate;
  }
  return task.status === "done" ? "Completed" : "No due date";
}

function getAssigneeBadge(
  assigneeId: string | null,
  resolveAssignee?: (assigneeId: string) => string,
): { initials: string; label: string } {
  if (!assigneeId) {
    return { initials: "—", label: "Unassigned" };
  }
  const label = resolveAssignee?.(assigneeId) ?? assigneeId;
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { initials: "—", label: "Unassigned" };
  }
  const initials =
    parts.length === 1
      ? parts[0].slice(0, 2).toUpperCase()
      : `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return { initials, label };
}

function KanbanBoard({
  tasks,
  onMoveTask,
  onCreateTask,
  onEditTask,
  resolveAssignee,
}: KanbanBoardProps) {
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const pendingDragRef = useRef<PointerDragSession | null>(null);
  const suppressedClickTaskIdRef = useRef<string | null>(null);

  const [keyboardDrag, setKeyboardDrag] = useState<KeyboardDragState | null>(
    null,
  );

  const [announcement, setAnnouncement] = useState("");
  const [openColumnMenu, setOpenColumnMenu] = useState<TaskStatus | null>(null);
  const [mobileStatus, setMobileStatus] = useState<TaskStatus>("todo");

  const tasksByStatus = useMemo(() => {
    const grouped: Record<TaskStatus, Task[]> = {
      todo: [],
      "in-progress": [],
      review: [],
      done: [],
    };
    for (const task of tasks) {
      grouped[task.status].push(task);
    }
    return grouped;
  }, [tasks]);

  function resolveDropTarget(clientX: number, clientY: number): DropTarget | null {
    const element = document.elementFromPoint(clientX, clientY);
    const columnEl = element?.closest<HTMLElement>("[data-status]");
    const newStatus = columnEl?.dataset.status;

    if (!columnEl || !isValidStatus(newStatus)) {
      return null;
    }

    const columnTasks = tasksByStatus[newStatus];
    const cardEl = element?.closest<HTMLElement>("[data-task-index]");

    if (cardEl && columnEl.contains(cardEl)) {
      const cardIndex = Number(cardEl.dataset.taskIndex);
      if (!Number.isNaN(cardIndex)) {
        const rect = cardEl.getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;
        return {
          status: newStatus,
          index: clientY < midpoint ? cardIndex : cardIndex + 1,
        };
      }
    }

    if (columnTasks.length === 0) {
      return { status: newStatus, index: 0 };
    }

    if (element?.closest(".add-task-button")) {
      return { status: newStatus, index: columnTasks.length };
    }

    const cardElements = Array.from(
      columnEl.querySelectorAll<HTMLElement>("[data-task-index]"),
    ).sort(
      (a, b) => Number(a.dataset.taskIndex) - Number(b.dataset.taskIndex),
    );

    for (const candidate of cardElements) {
      const candidateIndex = Number(candidate.dataset.taskIndex);
      if (Number.isNaN(candidateIndex)) continue;
      const rect = candidate.getBoundingClientRect();
      const midpoint = rect.top + rect.height / 2;
      if (clientY < midpoint) {
        return { status: newStatus, index: candidateIndex };
      }
    }

    const lastCard = cardElements[cardElements.length - 1];
    const lastIndex = Number(lastCard?.dataset.taskIndex);
    return {
      status: newStatus,
      index: Number.isNaN(lastIndex)
        ? columnTasks.length
        : Math.min(columnTasks.length, lastIndex + 1),
    };
  }

  function releaseCapture(event: PointerEvent<HTMLElement>) {
    if (
      typeof event.currentTarget.hasPointerCapture === "function" &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  }

  function handlePointerDown(
    event: PointerEvent<HTMLElement>,
    task: Task,
    index: number,
  ) {
    if (event.button !== 0) return;

    suppressedClickTaskIdRef.current = null;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pendingDragRef.current = {
      taskId: task.id,
      sourceStatus: task.status,
      sourceIndex: index,
      startX: event.clientX,
      startY: event.clientY,
      isDragging: false,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLElement>) {
    const session = pendingDragRef.current;
    if (!session) return;

    if (!session.isDragging) {
      const distance = Math.hypot(
        event.clientX - session.startX,
        event.clientY - session.startY,
      );
      if (distance <= DRAG_THRESHOLD_PX) return;

      session.isDragging = true;
      suppressedClickTaskIdRef.current = session.taskId;
      setDraggedTaskId(session.taskId);
    }

    const candidate = resolveDropTarget(event.clientX, event.clientY);
    const nextTarget =
      candidate &&
      !isNoOpDrop(
        session.sourceStatus,
        session.sourceIndex,
        candidate.status,
        candidate.index,
      )
        ? candidate
        : null;

    setDropTarget((prev) =>
      prev?.status === nextTarget?.status && prev?.index === nextTarget?.index
        ? prev
        : nextTarget,
    );
  }

  function handlePointerUp(event: PointerEvent<HTMLElement>) {
    const session = pendingDragRef.current;
    pendingDragRef.current = null;
    releaseCapture(event);

    if (!session || !session.isDragging) {
      setDraggedTaskId(null);
      setDropTarget(null);
      return;
    }

    const draggedId = session.taskId;
    suppressedClickTaskIdRef.current = draggedId;
    queueMicrotask(() => {
      if (suppressedClickTaskIdRef.current === draggedId) {
        suppressedClickTaskIdRef.current = null;
      }
    });

    const finalTarget = resolveDropTarget(event.clientX, event.clientY);

    setDraggedTaskId(null);
    setDropTarget(null);

    if (!finalTarget) return;
    if (
      isNoOpDrop(
        session.sourceStatus,
        session.sourceIndex,
        finalTarget.status,
        finalTarget.index,
      )
    ) {
      return;
    }

    onMoveTask(session.taskId, finalTarget.status, finalTarget.index);
  }

  function handlePointerCancel(event: PointerEvent<HTMLElement>) {
    const session = pendingDragRef.current;
    pendingDragRef.current = null;
    releaseCapture(event);
    if (session?.isDragging) {
      const cancelledId = session.taskId;
      suppressedClickTaskIdRef.current = cancelledId;
      queueMicrotask(() => {
        if (suppressedClickTaskIdRef.current === cancelledId) {
          suppressedClickTaskIdRef.current = null;
        }
      });
    }
    setDraggedTaskId(null);
    setDropTarget(null);
  }

  function handleCardClick(event: MouseEvent<HTMLElement>, task: Task) {
    if (suppressedClickTaskIdRef.current === task.id) {
      suppressedClickTaskIdRef.current = null;
      return;
    }
    if ((event.target as HTMLElement | null)?.closest("button")) {
      return;
    }
    onEditTask?.(task);
  }

  function handleKeyboardDrag(
    event: KeyboardEvent<HTMLElement>,
    task: Task,
    index: number,
  ) {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();

      if (!keyboardDrag) {
        setKeyboardDrag({
          taskId: task.id,
          sourceStatus: task.status,
          sourceIndex: index,
          status: task.status,
          index,
        });
        setAnnouncement(
          `${task.title} picked up. Use arrow keys to move.`,
        );
      } else if (keyboardDrag.taskId === task.id) {
        if (
          isNoOpDrop(
            keyboardDrag.sourceStatus,
            keyboardDrag.sourceIndex,
            keyboardDrag.status,
            keyboardDrag.index,
          )
        ) {
          setAnnouncement(`${task.title} position unchanged.`);
        } else {
          onMoveTask(task.id, keyboardDrag.status, keyboardDrag.index);
          setAnnouncement(`${task.title} moved to ${keyboardDrag.status}.`);
        }
        setKeyboardDrag(null);
      }

      return;
    }

    if (!keyboardDrag || keyboardDrag.taskId !== task.id) return;

    if (event.key === "Escape") {
      setKeyboardDrag(null);
      setAnnouncement("Move cancelled.");
      return;
    }

    const statuses: TaskStatus[] = ["todo", "in-progress", "review", "done"];
    const currentColIndex = statuses.indexOf(keyboardDrag.status);

    if (event.key === "ArrowRight" && currentColIndex < statuses.length - 1) {
      event.preventDefault();
      const nextStatus = statuses[currentColIndex + 1];
      const nextIndex = Math.min(
        keyboardDrag.index,
        tasksByStatus[nextStatus].length,
      );
      setKeyboardDrag({ ...keyboardDrag, status: nextStatus, index: nextIndex });
      setAnnouncement(`Moving to ${nextStatus}.`);
      return;
    }

    if (event.key === "ArrowLeft" && currentColIndex > 0) {
      event.preventDefault();
      const nextStatus = statuses[currentColIndex - 1];
      const nextIndex = Math.min(
        keyboardDrag.index,
        tasksByStatus[nextStatus].length,
      );
      setKeyboardDrag({ ...keyboardDrag, status: nextStatus, index: nextIndex });
      setAnnouncement(`Moving to ${nextStatus}.`);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      let nextIndex = keyboardDrag.index - 1;
      if (
        keyboardDrag.status === keyboardDrag.sourceStatus &&
        nextIndex === keyboardDrag.sourceIndex + 1
      ) {
        nextIndex -= 1;
      }
      if (nextIndex >= 0) {
        setKeyboardDrag({ ...keyboardDrag, index: nextIndex });
        setAnnouncement(`Moving to position ${nextIndex + 1}.`);
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const maxIndex = tasksByStatus[keyboardDrag.status].length;
      let nextIndex = keyboardDrag.index + 1;
      if (
        keyboardDrag.status === keyboardDrag.sourceStatus &&
        nextIndex === keyboardDrag.sourceIndex + 1
      ) {
        nextIndex += 1;
      }
      if (nextIndex <= maxIndex) {
        setKeyboardDrag({ ...keyboardDrag, index: nextIndex });
        setAnnouncement(`Moving to position ${nextIndex + 1}.`);
      }
    }
  }

  const activeDropTarget: DropTarget | null =
    dropTarget ??
    (keyboardDrag &&
    !isNoOpDrop(
      keyboardDrag.sourceStatus,
      keyboardDrag.sourceIndex,
      keyboardDrag.status,
      keyboardDrag.index,
    )
      ? { status: keyboardDrag.status, index: keyboardDrag.index }
      : null);

  return (
    <div className="kanban-board">
      <nav className="mobile-status-tabs" aria-label="Task status">
        {columns.map((column) => (
          <button
            key={column.status}
            type="button"
            className={`mobile-status-tab${mobileStatus === column.status ? " active" : ""}`}
            aria-pressed={mobileStatus === column.status}
            onClick={() => setMobileStatus(column.status)}
          >
            <span>{column.title}</span>
            <span className="mobile-status-count">{tasksByStatus[column.status].length}</span>
          </button>
        ))}
      </nav>

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      {columns.map((column) => {
        const columnTasks = tasksByStatus[column.status];
        const isColumnDropTarget = activeDropTarget?.status === column.status;

        return (
          <section
            className={`kanban-column${isColumnDropTarget ? " drop-target" : ""}${mobileStatus === column.status ? " mobile-active" : ""}`}
            key={column.status}
            data-status={column.status}
            aria-label={column.title}
          >
            <div className="column-heading">
              <div className="column-title">
                <span className={`status-dot ${column.color}`} />
                <h2>{column.title}</h2>
                <span className="task-count">{columnTasks.length}</span>
              </div>

              <button
                className="icon-button small"
                aria-label={`More options for ${column.title}`}
                aria-expanded={openColumnMenu === column.status}
                type="button"
                onClick={() => setOpenColumnMenu((current) => current === column.status ? null : column.status)}
              >
                <MoreHorizontal size={19} />
              </button>
            </div>

            {openColumnMenu === column.status && (
              <div className="saved-view-item" role="group" aria-label={`${column.title} actions`} style={{ marginBottom: 10, padding: 10 }}>
                <button type="button" onClick={() => { onCreateTask(column.status); setOpenColumnMenu(null); }}>
                  <Plus size={14} /> Add task to {column.title}
                </button>
                <button type="button" onClick={() => setOpenColumnMenu(null)}>Close menu</button>
              </div>
            )}

            <VirtualizedTaskList
              tasks={columnTasks}
              emptySlot={
                isColumnDropTarget ? (
                  <div
                    className="kanban-drop-indicator kanban-drop-indicator-empty"
                    data-testid="kanban-drop-indicator"
                    data-drop-position="empty"
                    aria-hidden="true"
                  >
                    Drop task here
                  </div>
                ) : undefined
              }
              renderTask={(task, index) => {
                const showDropBefore =
                  isColumnDropTarget && activeDropTarget.index === index;
                const showDropAfter =
                  isColumnDropTarget &&
                  index === columnTasks.length - 1 &&
                  activeDropTarget.index === columnTasks.length;

                const assigneeBadge = getAssigneeBadge(
                  task.assigneeId,
                  resolveAssignee,
                );

                return (
                  <div className="task-card-slot">
                    {showDropBefore && (
                      <div
                        className="kanban-drop-indicator kanban-drop-indicator-before"
                        data-testid="kanban-drop-indicator"
                        data-drop-position="before"
                        aria-hidden="true"
                      />
                    )}

                    <article
                      className={`task-card ${
                        draggedTaskId === task.id ? "dragging" : ""
                      } ${keyboardDrag?.taskId === task.id ? "keyboard-dragging" : ""}`}
                      key={task.id}
                      data-task-id={task.id}
                      data-task-index={index}
                      data-task-status={column.status}
                      tabIndex={0}
                      role="group"
                      onClick={(event) => handleCardClick(event, task)}
                      onKeyDown={(event) =>
                        handleKeyboardDrag(event, task, index)
                      }
                      onPointerDown={(event) =>
                        handlePointerDown(event, task, index)
                      }
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerCancel}
                      style={{ touchAction: "none", cursor: "grab" }}
                    >
                      <div className="task-card-top">
                        <span className={`priority ${task.priority}`}>
                          {task.priority}
                        </span>

                        <button
                          className="icon-button small"
                          aria-label={`More options for ${task.title}`}
                          type="button"
                          onPointerDown={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                          onClick={(event) => {
                            event.stopPropagation();
                            onEditTask?.(task);
                          }}
                        >
                          <MoreHorizontal size={17} />
                        </button>
                      </div>

                      <h3>{task.title}</h3>
                      <p>{task.description}</p>

                      <div className="task-tags">
                        {task.tags.map((tag) => (
                          <span key={tag}>{tag}</span>
                        ))}
                      </div>

                      <div className="task-card-footer">
                        <div className="task-date">
                          {column.status === "done" ? (
                            <CheckCircle2 size={15} />
                          ) : column.status === "in-progress" ? (
                            <Clock size={15} />
                          ) : (
                            <Circle size={15} />
                          )}

                          <span>{formatCardDate(task)}</span>
                        </div>

                        <div
                          className="task-assignee"
                          title={assigneeBadge.label}
                        >
                          {assigneeBadge.initials}
                        </div>
                      </div>
                    </article>

                    {showDropAfter && (
                      <div
                        className="kanban-drop-indicator kanban-drop-indicator-after"
                        data-testid="kanban-drop-indicator"
                        data-drop-position="after"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                );
              }}
            />

            <button
              className="add-task-button"
              type="button"
              onClick={() => onCreateTask(column.status)}
            >
              <Plus size={16} />
              Add a task
            </button>
          </section>
        );
      })}
    </div>
  );
}

export default KanbanBoard;
