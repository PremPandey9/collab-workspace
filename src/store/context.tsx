import { createContext, useContext, type ReactNode } from "react";
import { useWorkspaceState } from "./react";
import type { WorkspaceState } from "./types";
import type { WorkspaceStore } from "./workspaceStore";

const WorkspaceStoreContext = createContext<WorkspaceStore | null>(null);

export interface WorkspaceProviderProps {
  store: WorkspaceStore;
  children: ReactNode;
}

/*
 * One stable store instance per application, shared through context.
 * Create the store once at the app boundary and pass it in here.
 */
export function WorkspaceProvider({
  store,
  children,
}: WorkspaceProviderProps) {
  return (
    <WorkspaceStoreContext.Provider value={store}>
      {children}
    </WorkspaceStoreContext.Provider>
  );
}

export function useWorkspaceStore(): WorkspaceStore {
  const store = useContext(WorkspaceStoreContext);
  if (!store) {
    throw new Error(
      "useWorkspaceStore must be used inside a WorkspaceProvider.",
    );
  }
  return store;
}

export function useWorkspace(): WorkspaceState {
  return useWorkspaceState(useWorkspaceStore());
}
