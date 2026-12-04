// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ConflictModal from "../src/components/ConflictModal";
import type { SyncConflict } from "../src/sync/syncManager";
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

const conflict: SyncConflict = {
  taskId: "t-1",
  local: makeTask("t-1", "Local edit"),
  remote: makeTask("t-1", "Remote edit"),
};

describe("ConflictModal", () => {
  it("shows both versions and resolves with the chosen side", () => {
    const onResolve = vi.fn();
    render(
      <ConflictModal
        conflicts={[conflict]}
        resolveAssignee={(id) => `Person ${id}`}
        onResolve={onResolve}
      />,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Local edit")).toBeTruthy();
    expect(screen.getByText("Remote edit")).toBeTruthy();

    fireEvent.click(screen.getByText("Keep remote version"));
    expect(onResolve).toHaveBeenCalledWith("t-1", "remote");

    fireEvent.click(screen.getByText("Keep local version"));
    expect(onResolve).toHaveBeenCalledWith("t-1", "local");
  });

  it("renders nothing when there are no conflicts", () => {
    const { container } = render(
      <ConflictModal conflicts={[]} onResolve={() => undefined} />,
    );
    expect(container.innerHTML).toBe("");
  });
});
