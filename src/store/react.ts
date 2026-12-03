import { useSyncExternalStore } from "react";
import type { WorkspaceState } from "./types";
import type { WorkspaceStore } from "./workspaceStore";

/*
 * The safe way to read the store from React.
 *
 * useSyncExternalStore compares snapshots with Object.is, so the
 * snapshot must be a stable reference. Returning the whole immutable
 * state object (which only changes when a command commits) is stable.
 * Do not return a freshly built array from the snapshot function.
 */
export function useWorkspaceState(store: WorkspaceStore): WorkspaceState {
  return useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );
}
