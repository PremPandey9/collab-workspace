import type { Command } from "./commands";
import { WorkspaceError } from "./commands";

/*
 * Command history with a hard cap.
 *
 * undoStack: operations that can be undone (oldest first)
 * redoStack: operations that were undone and can be reapplied
 *
 * Any new command clears the redo stack, which is standard
 * editor behaviour: once you branch off, the old future is gone.
 */
export class CommandHistory {
  private readonly undoStack: Command[] = [];
  private readonly redoStack: Command[] = [];
  private readonly limit: number;

  constructor(limit = 50) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new WorkspaceError(
        "History limit must be a positive integer (for example 50).",
      );
    }
    this.limit = limit;
  }

  get maxSize(): number {
    return this.limit;
  }

  get undoSize(): number {
    return this.undoStack.length;
  }

  get redoSize(): number {
    return this.redoStack.length;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  record(command: Command): void {
    this.undoStack.push(command);

    if (this.undoStack.length > this.limit) {
      this.undoStack.splice(0, this.undoStack.length - this.limit);
    }

    this.redoStack.length = 0;
  }

  labels(): string[] {
    return this.undoStack.map((command) => command.label);
  }

  popUndo(): Command | undefined {
    return this.undoStack.pop();
  }

  popRedo(): Command | undefined {
    return this.redoStack.pop();
  }

  pushUndo(command: Command): void {
    this.undoStack.push(command);
    if (this.undoStack.length > this.limit) {
      this.undoStack.splice(0, this.undoStack.length - this.limit);
    }
  }

  pushRedo(command: Command): void {
    this.redoStack.push(command);
  }
}
