
import { useState } from "react";
import { useWorkspaceState } from "../store/react";
import type { WorkspaceStore } from "../store/workspaceStore";
import type { MockRemoteServer } from "../sync/mockRemote";
import type { SyncManager } from "../sync/syncManager";
import "./syncPanel.css";

export interface SyncPanelProps {
  store: WorkspaceStore;
  manager: SyncManager;
  remote: MockRemoteServer;
  online: boolean;
  onToggleOnline: () => void;
  onSync: () => Promise<void>;
  onRollback: () => void;
}

function stripDemoSuffix(title: string): string {
  return title.replace(/ - (local|remote)( \d+)?$/, "");
}

function formatTime(value: string | null): string {
  if (!value) return "never";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "never"
    : date.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
}

export default function SyncPanel({
  store,
  manager,
  remote,
  online,
  onToggleOnline,
  onSync,
  onRollback,
}: SyncPanelProps) {
  const state = useWorkspaceState(store);
  const [busy, setBusy] = useState(false);
  const [simulateFailures, setSimulateFailures] = useState(
    remote.failure > 0,
  );

  const sync = state.sync;
  const pending = sync.pendingTaskIds.length;

  const runSync = async () => {
    if (busy || !online) return;

    setBusy(true);

    try {
      await onSync();
    } finally {
      setBusy(false);
    }
  };

  const makeLocalEdit = () => {
    const task = store.getTasks()[0];
    if (!task) return;

    store.updateTask(task.id, {
      title: `${stripDemoSuffix(task.title)} - local`,
    });
  };

  const makeConflict = () => {
    const task = store.getTasks()[0];
    if (!task) return;

    const base = stripDemoSuffix(task.title);

    store.updateTask(task.id, {
      title: `${base} - local`,
    });

    remote.simulateRemoteEdit(task.id, {
      title: `${base} - remote`,
    });
  };

  const toggleFailures = (next: boolean) => {
    setSimulateFailures(next);
    remote.setFailureRate(next ? 0.5 : 0);
  };

  return (
    <section className="sync-panel" aria-label="Synchronization">
      <div className="sync-head">
        <div>
          <p className="sync-eyebrow">MOCK SYNC</p>

          <div className="sync-title-row">
            <span className={`sync-badge sync-status-${sync.status}`}>
              {sync.status}
            </span>

            <span className={`sync-net ${online ? "is-online" : "is-offline"}`}>
              {online ? "online" : "offline"}
            </span>

            <span className="sync-pending">{pending} pending</span>
          </div>
        </div>

        <div className="sync-meta">
          <span>
            Last synced <strong>{formatTime(sync.lastSyncedAt)}</strong>
          </span>

          <span>
            History <strong>{store.historySize}</strong>
          </span>
        </div>
      </div>

      {sync.error !== null && (
        <p className="sync-error" role="alert">
          {sync.error}
        </p>
      )}

      <div className="sync-actions">
        <button
          type="button"
          className="sync-btn sync-btn-primary"
          disabled={busy || !online || manager.isSyncing}
          onClick={() => void runSync()}
        >
          {busy || manager.isSyncing
            ? "Syncing..."
            : sync.status === "failed"
              ? "Retry sync"
              : "Sync now"}
        </button>

        <button
          type="button"
          className="sync-btn"
          disabled={pending === 0 || busy || manager.isSyncing}
          onClick={onRollback}
        >
          Rollback pending
        </button>

        <button
          type="button"
          className="sync-btn"
          disabled={manager.isSyncing}
          onClick={makeLocalEdit}
        >
          Edit a task
        </button>

        <button
          type="button"
          className="sync-btn"
          disabled={manager.isSyncing}
          onClick={makeConflict}
        >
          Create conflict
        </button>

        <button
          type="button"
          className="sync-btn"
          onClick={onToggleOnline}
        >
          {online ? "Go offline" : "Go online"}
        </button>

        <label className="sync-toggle">
          <input
            type="checkbox"
            checked={simulateFailures}
            onChange={(event) => toggleFailures(event.target.checked)}
          />
          Simulate 50% failures
        </label>
      </div>
    </section>
  );
}
