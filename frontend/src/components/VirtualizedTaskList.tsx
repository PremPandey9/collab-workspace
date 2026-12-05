import { useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ReactNode } from "react";
import type { Task } from "../../../src/types/workspace";

interface VirtualizedTaskListProps {
  tasks: Task[];
  renderTask: (task: Task, index: number) => ReactNode;
  emptySlot?: ReactNode;
}

function VirtualizedTaskList({
  tasks,
  renderTask,
  emptySlot,
}: VirtualizedTaskListProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 650px)");
    const updateLayout = () => setIsMobile(mediaQuery.matches);

    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, []);

  const virtualizer = useVirtualizer({
    count: tasks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 180,
    overscan: 3,
    getItemKey: (index) => tasks[index]?.id ?? index,
    enabled: !isMobile,
  });

  if (isMobile) {
    return (
      <div className="task-list task-list-mobile">
        {tasks.length === 0 && emptySlot
          ? emptySlot
          : tasks.map((task, index) => (
              <div key={task.id} data-task-index={index}>
                {renderTask(task, index)}
              </div>
            ))}
      </div>
    );
  }

  return (
    <div ref={parentRef} className="task-list">
      {tasks.length === 0 && emptySlot ? (
        emptySlot
      ) : (
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: "100%",
            position: "relative",
          }}
        >
          {virtualizer.getVirtualItems().map((virtualItem) => {
            const task = tasks[virtualItem.index];
            if (!task) return null;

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
                {renderTask(task, virtualItem.index)}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default VirtualizedTaskList;
