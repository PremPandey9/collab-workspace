// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useMemo } from "react";
import { afterEach, describe, expect, it } from "vitest";
import DataGrid from "../src/components/DataGrid";
import { useWorkspaceState } from "../src/store/react";
import { WorkspaceStore } from "../src/store/workspaceStore";
import type { Task } from "../src/types/workspace";

afterEach(cleanup);

const STAMP = "2026-01-01T00:00:00.000Z";

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    description: "",
    status: "todo",
    priority: "medium",
    assigneeId: null,
    dueDate: null,
    tags: [],
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

function makeTasks(count: number): Task[] {
  return Array.from({ length: count }, (_, index) =>
    makeTask(String(index + 1), { title: `Task ${index + 1}` }),
  );
}

function setScrollTop(element: HTMLElement, value: number): void {
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    writable: true,
    value,
  });
  fireEvent.scroll(element);
}

function Harness({ store }: { store: WorkspaceStore }) {
  const state = useWorkspaceState(store);
  const tasks = useMemo(() => store.getTasks(), [state, store]);
  return <DataGrid tasks={tasks} height={200} rowHeight={40} overscan={0} />;
}

describe("DataGrid virtualization", () => {
  it("mounts only the visible window plus overscan for 1,000 tasks", () => {
    render(
      <DataGrid tasks={makeTasks(1000)} height={400} rowHeight={40} overscan={3} />,
    );

    const rows = screen.getAllByTestId("data-grid-row");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(16);

    const indexes = rows.map((row) => Number(row.getAttribute("data-index")));
    expect(Math.min(...indexes)).toBe(0);
    expect(Math.max(...indexes)).toBeLessThan(20);

    expect(screen.getByText("Task 1")).toBeTruthy();
    expect(screen.queryByText("Task 999")).toBeNull();
  });

  it("replaces the mounted window on scroll", () => {
    render(
      <DataGrid tasks={makeTasks(1000)} height={400} rowHeight={40} overscan={3} />,
    );

    const scroll = screen.getByTestId("data-grid-scroll");
    setScrollTop(scroll, 40 * 500);

    const rows = screen.getAllByTestId("data-grid-row");
    expect(rows.length).toBeLessThanOrEqual(16);

    const indexes = rows.map((row) => Number(row.getAttribute("data-index")));
    expect(Math.min(...indexes)).toBeGreaterThanOrEqual(490);
    expect(Math.min(...indexes)).toBeLessThanOrEqual(500);
    expect(screen.getByText("Task 501")).toBeTruthy();
    expect(screen.queryByText("Task 1")).toBeNull();
  });

  it("clamps the window at the end of the list", () => {
    render(
      <DataGrid tasks={makeTasks(1000)} height={400} rowHeight={40} overscan={3} />,
    );

    setScrollTop(screen.getByTestId("data-grid-scroll"), 10_000_000);

    const rows = screen.getAllByTestId("data-grid-row");
    expect(rows.length).toBeLessThanOrEqual(16);
    expect(screen.getByText("Task 1000")).toBeTruthy();
  });

  it("states how many rows are actually rendered", () => {
    render(
      <DataGrid tasks={makeTasks(1000)} height={400} rowHeight={40} overscan={3} />,
    );

    expect(
      screen.getByText(/Showing 1–13 of 1000/),
    ).toBeTruthy();
    expect(screen.getByText(/13 rows rendered/)).toBeTruthy();
  });
});

describe("DataGrid rendering", () => {
  it("renders all six required columns", () => {
    render(<DataGrid tasks={[makeTask("1")]} />);

    for (const label of [
      "Task Title",
      "Status",
      "Priority",
      "Assignee",
      "Due Date",
      "Last Updated",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it("shows assignee names and the unassigned fallback", () => {
    render(
      <DataGrid
        tasks={[
          makeTask("a", { assigneeId: "u-1" }),
          makeTask("b"),
        ]}
        height={200}
        rowHeight={40}
        overscan={0}
        resolveAssignee={(id) => (id === "u-1" ? "Prem Pandey" : id)}
      />,
    );

    expect(screen.getByText("Prem Pandey")).toBeTruthy();
    expect(screen.getByText("Unassigned")).toBeTruthy();
  });

  it("shows an empty state", () => {
    render(<DataGrid tasks={[]} />);
    expect(screen.getByText("No tasks to display.")).toBeTruthy();
    expect(screen.queryAllByTestId("data-grid-row")).toHaveLength(0);
  });
});

describe("DataGrid store binding", () => {
  it("reflects store updates and undo in the grid", () => {
    const store = new WorkspaceStore([makeTask("a")]);
    render(<Harness store={store} />);

    expect(screen.getByText("Task a")).toBeTruthy();

    act(() => {
      store.updateTask("a", { title: "Renamed in store", status: "done" });
    });

    expect(screen.getByText("Renamed in store")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();

    act(() => {
      store.undo();
    });

    expect(screen.getByText("Task a")).toBeTruthy();
    expect(screen.getByText("To do")).toBeTruthy();
  });
});
