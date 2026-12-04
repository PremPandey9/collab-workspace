import VirtualizedTaskList from "./VirtualizedTaskList";
import { useState } from "react";
import type { PointerEvent, KeyboardEvent } from "react";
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
  onMoveTask: (taskId: string, status: TaskStatus) => void;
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

function KanbanBoard({ tasks, onMoveTask }: KanbanBoardProps) {
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

    const [keyboardDrag, setKeyboardDrag] = useState<{
        taskId: string;
        status: TaskStatus;
    } | null>(null);

    const [announcement, setAnnouncement] = useState("");

  function handlePointerDown(
    event: PointerEvent<HTMLElement>,
    taskId: string
  ) {
    if (event.button !== 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    setDraggedTaskId(taskId);
  }

  function handlePointerUp(event: PointerEvent<HTMLElement>) {
    if (!draggedTaskId) return;

    const element = document.elementFromPoint(
      event.clientX,
      event.clientY
    );

    const column = element?.closest<HTMLElement>("[data-status]");
    const newStatus = column?.dataset.status as TaskStatus | undefined;

    if (
      newStatus &&
      columns.some((item) => item.status === newStatus)
    ) {
      onMoveTask(draggedTaskId, newStatus);
    }

    setDraggedTaskId(null);
  }

  function handlePointerCancel() {
    setDraggedTaskId(null);
  }
    function handleKeyboardDrag(event: KeyboardEvent<HTMLElement>, task: Task) {
    if (event.key === " " || event.key === "Enter") {
        event.preventDefault();

        if (!keyboardDrag) {
        setKeyboardDrag({ taskId: task.id, status: task.status });
        setAnnouncement(`${task.title} picked up. Use left and right arrow keys to move.`);
        } else if (keyboardDrag.taskId === task.id) {
        onMoveTask(task.id, keyboardDrag.status);
        setAnnouncement(`${task.title} moved to ${keyboardDrag.status}.`);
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
    const currentIndex = statuses.indexOf(keyboardDrag.status);

    if (event.key === "ArrowRight" && currentIndex < statuses.length - 1) {
        const nextStatus = statuses[currentIndex + 1];
        setKeyboardDrag({ ...keyboardDrag, status: nextStatus });
        setAnnouncement(`Moving to ${nextStatus}.`);
    }

    if (event.key === "ArrowLeft" && currentIndex > 0) {
        const nextStatus = statuses[currentIndex - 1];
        setKeyboardDrag({ ...keyboardDrag, status: nextStatus });
        setAnnouncement(`Moving to ${nextStatus}.`);
    }
    }
  return (
    <div className="kanban-board">

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      {columns.map((column) => {
        const columnTasks = tasks.filter(
          (task) => task.status === column.status
        );

        return (
          <section
            className="kanban-column"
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
                type="button"
              >
                <MoreHorizontal size={19} />
              </button>
            </div>

            <VirtualizedTaskList
              tasks={columnTasks}
              renderTask={(task) => (
            
              
                <article
                  className={`task-card ${
                    draggedTaskId === task.id ? "dragging" : ""
                  } ${keyboardDrag?.taskId === task.id ? "keyboard-dragging" : ""}`}
                  key={task.id}
                  tabIndex={0}
                  role="group"
                  onKeyDown={(event) => handleKeyboardDrag(event, task)}
                  
                  onPointerDown={(event) =>
                    handlePointerDown(event, task.id)
                  }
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

                      <span>
                        {column.status === "done"
                          ? "Completed"
                          : "No due date"}
                      </span>
                    </div>

                    <div className="task-assignee">P</div>
                  </div>
                </article>
              )}
            />

            <button className="add-task-button" type="button">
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
