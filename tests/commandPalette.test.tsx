
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CommandPalette from "../frontend/src/components/CommandPalette";

afterEach(() => {
  cleanup();
});

function renderPalette() {
  const onClose = vi.fn();
  const onCreateTask = vi.fn();
  const onSetView = vi.fn();
  const onUndo = vi.fn();
  const onRedo = vi.fn();

  render(
    <CommandPalette
      onClose={onClose}
      onCreateTask={onCreateTask}
      onSetView={onSetView}
      onUndo={onUndo}
      onRedo={onRedo}
      canUndo
      canRedo
    />,
  );

  return { onClose, onCreateTask, onSetView, onUndo, onRedo };
}

describe("Command Palette", () => {
  it("opens the Create submenu and executes New Task", () => {
    const { onCreateTask, onClose } = renderPalette();

    fireEvent.click(screen.getByRole("option", { name: /Create/ }));

    expect(screen.getByText("New Task")).toBeTruthy();

    fireEvent.click(screen.getByRole("option", { name: /New Task/ }));

    expect(onCreateTask).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("opens the Change View submenu and switches to Kanban", () => {
    const { onSetView, onClose } = renderPalette();

    fireEvent.click(screen.getByRole("option", { name: /Change View/ }));
    fireEvent.click(screen.getByRole("option", { name: /Kanban View/ }));

    expect(onSetView).toHaveBeenCalledWith("kanban");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports keyboard submenu navigation and returning to the root menu", () => {
    renderPalette();

    const search = screen.getByRole("textbox", { name: "Search commands" });

    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "ArrowRight" });

    expect(screen.getByText("Kanban View")).toBeTruthy();
    expect(screen.getByText("Grid View")).toBeTruthy();

    fireEvent.keyDown(search, { key: "ArrowLeft" });

    expect(screen.getByText("Change View")).toBeTruthy();
    expect(screen.getByText("Create")).toBeTruthy();
  });

  it("opens History and executes Undo and Redo", () => {
    const { onUndo, onClose } = renderPalette();

    fireEvent.click(screen.getByRole("option", { name: /History/ }));

    fireEvent.click(screen.getByRole("option", { name: /Undo last action/ }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("disables unavailable Undo and Redo commands", () => {
    const onClose = vi.fn();

    render(
      <CommandPalette
        onClose={onClose}
        onCreateTask={vi.fn()}
        onSetView={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        canUndo={false}
        canRedo={false}
      />,
    );

    fireEvent.click(screen.getByRole("option", { name: /History/ }));
    expect(
    (screen.getByRole("option", { name: /Undo last action/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    expect(
    (screen.getByRole("option", { name: /Redo last undone action/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("searches commands across menus", () => {
    renderPalette();

    fireEvent.change(
      screen.getByRole("textbox", { name: "Search commands" }),
      { target: { value: "Kanban" } },
    );

    expect(screen.getByText("Kanban View")).toBeTruthy();
  });

  it("returns to the root menu with Escape and closes with Escape again", () => {
    const { onClose } = renderPalette();

    const search = screen.getByRole("textbox", { name: "Search commands" });

    fireEvent.click(screen.getByRole("option", { name: /Create/ }));
    fireEvent.keyDown(search, { key: "Escape" });

    expect(screen.getByText("Change View")).toBeTruthy();

    fireEvent.keyDown(search, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
