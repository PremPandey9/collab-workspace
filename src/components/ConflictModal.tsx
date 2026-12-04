
import type { Task } from "../types/workspace";
import type { SyncConflict } from "../sync/syncManager";
import "./conflictModal.css";

export interface ConflictModalProps {
  conflicts: readonly SyncConflict[];
  resolveAssignee?: (assigneeId: string) => string;
  onResolve: (taskId: string, choice: "local" | "remote") => void;
}

function formatDate(value: string | null): string {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function VersionCard({
  label,
  task,
  resolveAssignee,
  tone,
}: {
  label: string;
  task: Task | null;
  resolveAssignee?: (assigneeId: string) => string;
  tone: "local" | "remote";
}) {
  return (
    <section className={`conflict-version conflict-version-${tone}`}>
      <h3>{label}</h3>

      {task === null ? (
        <p role="status" className="conflict-deleted">
          This task was deleted in this version.
        </p>
      ) : (
        <dl>
          <div>
            <dt>Title</dt>
            <dd>{task.title}</dd>
          </div>

          <div>
            <dt>Status</dt>
            <dd>{task.status}</dd>
          </div>

          <div>
            <dt>Priority</dt>
            <dd>{task.priority}</dd>
          </div>

          <div>
            <dt>Assignee</dt>
            <dd>
              {task.assigneeId
                ? resolveAssignee?.(task.assigneeId) ?? task.assigneeId
                : "Unassigned"}
            </dd>
          </div>

          <div>
            <dt>Due date</dt>
            <dd>{formatDate(task.dueDate)}</dd>
          </div>

          <div>
            <dt>Updated</dt>
            <dd>{formatDate(task.updatedAt)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

export default function ConflictModal({
  conflicts,
  resolveAssignee,
  onResolve,
}: ConflictModalProps) {
  if (conflicts.length === 0) return null;

  const conflict = conflicts[0];
  if (!conflict) return null;

  return (
    <div className="conflict-overlay" role="presentation">
      <div
        className="conflict-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-title"
      >
        <p className="conflict-eyebrow">SYNC CONFLICT</p>

        <h2 id="conflict-title">
          Local and remote versions differ
        </h2>

        <p className="conflict-sub">
          Task <code>{conflict.taskId}</code> has been changed or deleted
          in one or both places. Choose which version to keep.
          {conflicts.length > 1
            ? ` ${conflicts.length - 1} more conflict(s) after this one.`
            : ""}
        </p>

        <div className="conflict-grid">
          <VersionCard
            label="Local version"
            task={conflict.local}
            resolveAssignee={resolveAssignee}
            tone="local"
          />

          <VersionCard
            label="Remote version"
            task={conflict.remote}
            resolveAssignee={resolveAssignee}
            tone="remote"
          />
        </div>

        <div className="conflict-actions">
          <button
            type="button"
            className="conflict-btn"
            onClick={() => onResolve(conflict.taskId, "local")}
          >
            Keep local version
          </button>

          <button
            type="button"
            className="conflict-btn conflict-btn-primary"
            onClick={() => onResolve(conflict.taskId, "remote")}
          >
            Keep remote version
          </button>
        </div>
      </div>
    </div>
  );
}
