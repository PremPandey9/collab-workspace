import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { Trash2, X } from "lucide-react";

import type {
  Task,
  TaskPriority,
  TaskStatus,
} from "../../../src/types/workspace";

export interface AssigneeOption {
  id: string;
  name: string;
}

export interface TaskEditorSavePayload {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: string | null;
  dueDate: string | null;
}

export interface TaskEditorModalProps {
  isOpen: boolean;
  task: Task | null;
  initialStatus?: TaskStatus;
  assignees?: readonly AssigneeOption[];
  onClose: () => void;
  onSave: (payload: TaskEditorSavePayload, existingTask: Task | null) => void;
  onDelete?: (taskId: string) => void;
}

const STATUS_OPTIONS: readonly { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To Do" },
  { value: "in-progress", label: "In Progress" },
  { value: "review", label: "Review" },
  { value: "done", label: "Done" },
];

const PRIORITY_OPTIONS: readonly { value: TaskPriority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

function toDateInputValue(value: string | null): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? ""
    : parsed.toISOString().slice(0, 10);
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
  ].join(", ");

  return Array.from(container.querySelectorAll<HTMLElement>(selector));
}

function TaskEditorDialog({
  task,
  initialStatus = "todo",
  assignees = [],
  onClose,
  onSave,
  onDelete,
}: Omit<TaskEditorModalProps, "isOpen">) {
  const isEditing = task !== null;

  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [status, setStatus] = useState<TaskStatus>(
    task?.status ?? initialStatus,
  );
  const [priority, setPriority] = useState<TaskPriority>(
    task?.priority ?? "medium",
  );
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? "");
  const [dueDate, setDueDate] = useState(() =>
    toDateInputValue(task?.dueDate ?? null),
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    titleInputRef.current?.focus();

    return () => {
      previouslyFocused?.focus();
    };
  }, []);

  const hasCustomAssignee =
    assigneeId !== "" && !assignees.some((option) => option.id === assigneeId);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();

    if (event.key === "Escape") {
      event.preventDefault();
      if (confirmingDelete) {
        setConfirmingDelete(false);
        return;
      }
      onClose();
      return;
    }

    if (event.key === "Tab" && dialogRef.current) {
      const focusable = getFocusableElements(dialogRef.current);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  }

  function handleOverlayClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setError("Task title is required.");
      titleInputRef.current?.focus();
      return;
    }

    const trimmedDueDate = dueDate.trim();
    if (trimmedDueDate !== "" && Number.isNaN(Date.parse(trimmedDueDate))) {
      setError("Due date must be a valid date.");
      return;
    }

    const normalizedDueDate =
      trimmedDueDate === ""
        ? null
        : task?.dueDate && toDateInputValue(task.dueDate) === trimmedDueDate
          ? task.dueDate
          : trimmedDueDate;

    const normalizedAssignee =
      assigneeId.trim() === "" ? null : assigneeId.trim();

    try {
      onSave(
        {
          title: trimmedTitle,
          description: description.trim(),
          status,
          priority,
          assigneeId: normalizedAssignee,
          dueDate: normalizedDueDate,
        },
        task,
      );
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Failed to save task.",
      );
    }
  }

  function handleConfirmDelete() {
    if (!task || !onDelete) return;
    onDelete(task.id);
    onClose();
  }

  return (
    <div
      className="task-modal-overlay"
      role="presentation"
      onClick={handleOverlayClick}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        className="task-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-editor-title"
      >
        <div className="task-modal-header">
          <div>
            <p className="task-modal-eyebrow">
              {isEditing ? "EDIT TASK" : "NEW TASK"}
            </p>
            <h2 id="task-editor-title">
              {isEditing ? "Edit task details" : "Create a new task"}
            </h2>
          </div>

          <button
            type="button"
            className="icon-button"
            aria-label="Close task editor"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <form className="task-modal-form" onSubmit={handleSubmit} noValidate>
          {error !== null && (
            <p className="task-modal-error" role="alert">
              {error}
            </p>
          )}

          <label className="task-field">
            <span>Title *</span>
            <input
              ref={titleInputRef}
              type="text"
              value={title}
              placeholder="Enter task title"
              aria-invalid={error !== null && title.trim().length === 0}
              onChange={(event) => {
                setTitle(event.target.value);
                if (error && event.target.value.trim().length > 0) {
                  setError(null);
                }
              }}
            />
          </label>

          <label className="task-field">
            <span>Description</span>
            <textarea
              rows={3}
              value={description}
              placeholder="Add task details..."
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>

          <div className="task-field-grid">
            <label className="task-field">
              <span>Status</span>
              <select
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as TaskStatus)
                }
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="task-field">
              <span>Priority</span>
              <select
                value={priority}
                onChange={(event) =>
                  setPriority(event.target.value as TaskPriority)
                }
              >
                {PRIORITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="task-field">
              <span>Assignee</span>
              {assignees.length > 0 ? (
                <select
                  value={assigneeId}
                  onChange={(event) => setAssigneeId(event.target.value)}
                >
                  <option value="">Unassigned</option>
                  {hasCustomAssignee && (
                    <option value={assigneeId}>{assigneeId}</option>
                  )}
                  {assignees.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={assigneeId}
                  placeholder="Assignee ID (optional)"
                  onChange={(event) => setAssigneeId(event.target.value)}
                />
              )}
            </label>

            <label className="task-field">
              <span>Due date</span>
              <input
                type="date"
                value={dueDate}
                onChange={(event) => {
                  setDueDate(event.target.value);
                  if (error) setError(null);
                }}
              />
            </label>
          </div>

          {isEditing && onDelete && confirmingDelete && (
            <div className="task-delete-confirm" role="alert">
              <p>
                Delete <strong>{task.title}</strong>? You can restore it with
                Undo.
              </p>
              <div className="task-delete-confirm-actions">
                <button
                  type="button"
                  className="task-modal-btn"
                  onClick={() => setConfirmingDelete(false)}
                >
                  Keep task
                </button>
                <button
                  type="button"
                  className="task-modal-btn task-modal-btn-danger"
                  onClick={handleConfirmDelete}
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          )}

          <div className="task-modal-actions">
            {isEditing && onDelete && !confirmingDelete ? (
              <button
                type="button"
                className="task-modal-btn task-modal-btn-danger-outline"
                onClick={() => setConfirmingDelete(true)}
              >
                <Trash2 size={15} />
                Delete Task
              </button>
            ) : (
              <span />
            )}

            <div className="task-modal-actions-right">
              <button
                type="button"
                className="task-modal-btn"
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="task-modal-btn task-modal-btn-primary"
              >
                {isEditing ? "Save Changes" : "Create Task"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function TaskEditorModal(props: TaskEditorModalProps) {
  if (!props.isOpen) return null;

  const formKey = props.task
    ? `edit-${props.task.id}-${props.task.updatedAt}`
    : `create-${props.initialStatus ?? "todo"}`;

  return <TaskEditorDialog key={formKey} {...props} />;
}
