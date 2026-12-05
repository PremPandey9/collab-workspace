
import { useState } from "react";
import { Plus, Trash2, Filter, FolderPlus } from "lucide-react";

import type {
  FilterAST,
  FilterCondition,
  FilterField,
  FilterGroup,
  FilterOperator,
} from "../../../src/types/workspace";

interface FilterBuilderProps {
  onApply: (filter: FilterAST | null) => void;
}

const fields: { label: string; value: FilterField }[] = [
  { label: "Task Title", value: "title" },
  { label: "Status", value: "status" },
  { label: "Priority", value: "priority" },
  { label: "Assignee", value: "assigneeId" },
  { label: "Due Date", value: "dueDate" },
];

const operatorsByField: Record<
  FilterField,
  { label: string; value: FilterOperator }[]
> = {
  title: [
    { label: "Contains", value: "contains" },
    { label: "Equals", value: "equals" },
    { label: "Not Equals", value: "not-equals" },
  ],
  status: [
    { label: "Equals", value: "equals" },
    { label: "Not Equals", value: "not-equals" },
  ],
  priority: [
    { label: "Equals", value: "equals" },
    { label: "Not Equals", value: "not-equals" },
  ],
  assigneeId: [
    { label: "Equals", value: "equals" },
    { label: "Not Equals", value: "not-equals" },
  ],
  dueDate: [
    { label: "Equals", value: "equals" },
    { label: "Not Equals", value: "not-equals" },
    { label: "Less Than", value: "less-than" },
    { label: "Greater Than", value: "greater-than" },
  ],
};

function createCondition(): FilterCondition {
  return {
    type: "condition",
    field: "title",
    operator: "contains",
    value: "",
  };
}

function createGroup(): FilterGroup {
  return {
    type: "group",
    operator: "AND",
    conditions: [createCondition()],
  };
}

function updateAtPath(
  node: FilterAST,
  path: number[],
  updater: (current: FilterAST) => FilterAST
): FilterAST {
  if (path.length === 0) {
    return updater(node);
  }

  if (node.type !== "group") {
    return node;
  }

  const [index, ...remainingPath] = path;

  return {
    ...node,
    conditions: node.conditions.map((child, i) =>
      i === index
        ? updateAtPath(child, remainingPath, updater)
        : child
    ),
  };
}

function cleanFilter(node: FilterAST): FilterAST | null {
  if (node.type === "condition") {
    return node.value.trim() ? node : null;
  }

  const validChildren = node.conditions
    .map(cleanFilter)
    .filter((child): child is FilterAST => child !== null);

  if (validChildren.length === 0) {
    return null;
  }

  return {
    ...node,
    conditions: validChildren,
  };
}

function FilterBuilder({ onApply }: FilterBuilderProps) {
  const [root, setRoot] = useState<FilterGroup>(createGroup());

  function updateNode(
    path: number[],
    updater: (node: FilterAST) => FilterAST
  ) {
    setRoot((current) =>
      updateAtPath(current, path, updater) as FilterGroup
    );
  }

  function addCondition(path: number[]) {
    updateNode(path, (node) => {
      if (node.type !== "group") return node;

      return {
        ...node,
        conditions: [...node.conditions, createCondition()],
      };
    });
  }

  function addGroup(path: number[]) {
    updateNode(path, (node) => {
      if (node.type !== "group") return node;

      return {
        ...node,
        conditions: [...node.conditions, createGroup()],
      };
    });
  }

  function removeNode(path: number[]) {
    if (path.length === 0) return;

    const parentPath = path.slice(0, -1);
    const removeIndex = path[path.length - 1];

    updateNode(parentPath, (node) => {
      if (node.type !== "group") return node;

      return {
        ...node,
        conditions: node.conditions.filter(
          (_, index) => index !== removeIndex
        ),
      };
    });
  }

  function applyFilters() {
    onApply(cleanFilter(root));
  }

  function clearFilters() {
    setRoot(createGroup());
    onApply(null);
  }

  function renderNode(node: FilterAST, path: number[]) {
    if (node.type === "condition") {
      return (
        <div className="filter-condition" key={path.join("-")}>
          <select
            value={node.field}
            aria-label="Filter field"
            onChange={(event) =>
            updateNode(path, (current) => {
                const newField = event.target.value as FilterField;

                return {
                ...(current as FilterCondition),
                field: newField,
                operator: operatorsByField[newField][0].value,
                };
            })
            }
          >
            {fields.map((field) => (
              <option key={field.value} value={field.value}>
                {field.label}
              </option>
            ))}
          </select>

          <select
            value={node.operator}
            aria-label="Filter operator"
            onChange={(event) =>
              updateNode(path, (current) => ({
                ...(current as FilterCondition),
                operator: event.target.value as FilterOperator,
              }))
            }
          >
            {operatorsByField[node.field].map((operator) => (
              <option key={operator.value} value={operator.value}>
                {operator.label}
              </option>
            ))}
          </select>



            {node.field === "status" ? (
            <select
                aria-label="Filter value"
                value={node.value}
                onChange={(event) =>
                updateNode(path, (current) => ({
                    ...(current as FilterCondition),
                    value: event.target.value,
                }))
                }
            >
                <option value="">Select Status</option>
                <option value="todo">To Do</option>
                <option value="in-progress">In Progress</option>
                <option value="review">Review</option>
                <option value="done">Done</option>
            </select>
            ) : node.field === "priority" ? (
            <select
                aria-label="Filter value"
                value={node.value}
                onChange={(event) =>
                updateNode(path, (current) => ({
                    ...(current as FilterCondition),
                    value: event.target.value,
                }))
                }
                >         
                <option value="">Select Priority</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
            </select>
            ) : node.field === "dueDate" ? (
            <input
                type="date"
                aria-label="Filter value"
                value={node.value}
                onChange={(event) =>
                updateNode(path, (current) => ({
                    ...(current as FilterCondition),
                    value: event.target.value,
                }))
                }
            />
            ) : (
            <input
                type="text"
                placeholder="Enter value..."
                aria-label="Filter value"
                value={node.value}
                onChange={(event) =>
                updateNode(path, (current) => ({
                    ...(current as FilterCondition),
                    value: event.target.value,
                }))
                }
            />
            )}

          {path.length > 0 && (
            <button
              type="button"
              className="filter-remove-button"
              aria-label="Remove condition"
              onClick={() => removeNode(path)}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="filter-group" key={path.join("-")}>
        <div className="filter-group-heading">
          <strong>
            {path.length === 0 ? "Root Group" : "Nested Group"}
          </strong>

          <select
            aria-label="Group logical operator"
            value={node.operator}
            onChange={(event) =>
              updateNode(path, (current) => ({
                ...(current as FilterGroup),
                operator: event.target.value as "AND" | "OR",
              }))
            }
          >
            <option value="AND">Match All (AND)</option>
            <option value="OR">Match Any (OR)</option>
          </select>

          {path.length > 0 && (
            <button
              type="button"
              className="filter-remove-button"
              aria-label="Remove group"
              onClick={() => removeNode(path)}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>

        <div className="filter-group-children">
          {node.conditions.map((child, index) =>
            renderNode(child, [...path, index])
          )}
        </div>

        <div className="filter-group-actions">
          <button
            type="button"
            onClick={() => addCondition(path)}
          >
            <Plus size={15} />
            Add Condition
          </button>

          <button
            type="button"
            onClick={() => addGroup(path)}
          >
            <FolderPlus size={15} />
            Add Nested Group
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="filter-builder">
      <div className="filter-builder-heading">
        <div>
          <Filter size={18} />
          <strong>Advanced Filters</strong>
        </div>

        <button type="button" onClick={clearFilters}>
          Clear All
        </button>
      </div>

      {renderNode(root, [])}

      <div className="filter-builder-actions">
        <button
          type="button"
          className="filter-apply-button"
          onClick={applyFilters}
        >
          Apply Filters
        </button>
      </div>
    </div>
  );
}

export default FilterBuilder;
