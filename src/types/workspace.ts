
/* =====================================
   SHARED WORKSPACE TYPES
   ===================================== */

// Task status
export type TaskStatus =
  | "todo"
  | "in-progress"
  | "review"
  | "done";

// Task priority
export type TaskPriority =
  | "low"
  | "medium"
  | "high"
  | "urgent";

// Application view
export type ViewMode = "grid" | "kanban";

// Task interface
export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: string | null;
  dueDate: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

// Filter condition
export type FilterField =
  | "title"
  | "status"
  | "priority"
  | "assigneeId"
  | "dueDate";

export type FilterOperator =
  | "equals"
  | "not-equals"
  | "contains"
  | "less-than"
  | "greater-than";

export interface FilterCondition {
  type: "condition";
  field: FilterField;
  operator: FilterOperator;
  value: string;
}

// Filter groups support AND / OR
export interface FilterGroup {
  type: "group";
  operator: "AND" | "OR";
  conditions: FilterAST[];
}

// Filter Abstract Syntax Tree
export type FilterAST =
  | FilterCondition
  | FilterGroup;

// Shared application commands
export type CommandAction =
  | {
      type: "CREATE_TASK";
      task: Task;
    }
  | {
      type: "UPDATE_TASK";
      taskId: string;
      changes: Partial<Task>;
    }
  | {
      type: "DELETE_TASK";
      taskId: string;
    }
  | {
      type: "MOVE_TASK";
      taskId: string;
      status: TaskStatus;
      position: number;
    }
  | {
      type: "ASSIGN_TASK";
      taskId: string;
      assigneeId: string | null;
    }
  | {
      type: "SET_VIEW";
      view: ViewMode;
    }
  | {
      type: "SET_FILTERS";
      filters: FilterAST | null;
    }
  | {
      type: "UNDO";
    }
  | {
      type: "REDO";
    };

// Synchronization state
export type SyncStatus =
  | "idle"
  | "pending"
  | "synced"
  | "failed"
  | "conflict";

export interface SyncState {
  status: SyncStatus;
  pendingTaskIds: string[];
  lastSyncedAt: string | null;
  error: string | null;
}
