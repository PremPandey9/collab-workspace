// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  WorkspaceProvider,
  useWorkspace,
  useWorkspaceStore,
} from "../src/store/context";
import { WorkspaceStore } from "../src/store/workspaceStore";
import type { Task } from "../src/types/workspace";

afterEach(cleanup);

const STAMP = "2026-01-01T00:00:00.000Z";

function makeTask(id: string, title: string): Task {
  return {
    id,
    title,
    description: "",
    status: "todo",
    priority: "medium",
    assigneeId: null,
    dueDate: null,
    tags: [],
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}

function Probe() {
  const store = useWorkspaceStore();
  const state = useWorkspace();
  return (
    <button
      type="button"
      onClick={() => store.updateTask("a", { title: "Updated title" })}
    >
      {state.tasksById.a?.title}
    </button>
  );
}

describe("WorkspaceProvider", () => {
  it("shares one store instance and re-renders on commits", async () => {
    const store = new WorkspaceStore([makeTask("a", "Original title")]);

    render(
      <WorkspaceProvider store={store}>
        <Probe />
        <Probe />
      </WorkspaceProvider>,
    );

    expect(screen.getAllByText("Original title")).toHaveLength(2);

    fireEvent.click(screen.getAllByRole("button")[0]!);

    await waitFor(() =>
      expect(screen.getAllByText("Updated title")).toHaveLength(2),
    );
    expect(store.getTask("a")?.title).toBe("Updated title");
  });

  it("throws when used outside a provider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    function Orphan() {
      useWorkspaceStore();
      return null;
    }

    expect(() => render(<Orphan />)).toThrow(/WorkspaceProvider/);
    spy.mockRestore();
  });
});
