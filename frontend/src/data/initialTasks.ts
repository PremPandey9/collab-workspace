import type { Task } from "../../../src/types/workspace";

const titles = [
  "Design workspace dashboard",
  "Build Kanban components",
  "Implement task management",
  "Review application design",
  "Prepare project documentation",
  "Improve application performance",
  "Add responsive layouts",
  "Write unit tests",
  "Fix navigation issues",
  "Optimize database queries",
  "Update user interface",
  "Implement search functionality",
  "Review accessibility",
  "Improve error handling",
  "Create reusable components",
];

const descriptions = [
  "Plan and implement the required workspace improvements.",
  "Review the implementation and verify expected behavior.",
  "Improve usability, reliability, and application performance.",
  "Complete development tasks and document the results.",
];

const statuses = ["todo", "in-progress", "review", "done"] as const;
const priorities = ["low", "medium", "high", "urgent"] as const;
const tags = ["React", "TypeScript", "Design", "Testing", "Backend", "UI", "Performance", "Documentation"];

const now = Date.now();

export const initialTasks: Task[] = Array.from(
  { length: 10_000 },
  (_, index) => {
    const number = index + 1;
    const createdAt = new Date(now - (index % 90) * 86_400_000).toISOString();

    return {
      id: `task-${String(number).padStart(5, "0")}`,
      title: `${titles[index % titles.length]} #${number}`,
      description: descriptions[index % descriptions.length],
      status: statuses[index % statuses.length],
      priority: priorities[Math.floor(index / 3) % priorities.length],
      assigneeId: null,
      dueDate: new Date(now + (index % 30) * 86_400_000).toISOString(),
      tags: [tags[index % tags.length], tags[(index + 3) % tags.length]],
      createdAt,
      updatedAt: createdAt,
    };
  },
);