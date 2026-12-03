
import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ReactNode } from "react";
import type { Task } from "../../../src/types/workspace";

interface VirtualizedTaskListProps {
  tasks: Task[];
  renderTask: (task: Task) => ReactNode;
}

function VirtualizedTaskList({
  tasks,
  renderTask,
}: VirtualizedTaskListProps) {
  const parentRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: tasks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 180,
    overscan: 3,
    getItemKey: (index) => tasks[index].id,
  });

  return (
    <div
      ref={parentRef}
      className="task-list"
    >
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: "100%",
          position: "relative",
        }}
      >
        {virtualizer.getVirtualItems().map((virtualItem) => {
          const task = tasks[virtualItem.index];

          return (
            <div
              key={virtualItem.key}
              data-index={virtualItem.index}
              ref={virtualizer.measureElement}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${virtualItem.start}px)`,
                paddingBottom: "12px",
              }}
            >
              {renderTask(task)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default VirtualizedTaskList;
