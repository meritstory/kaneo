import type Task from "@/types/task";

export function isHierarchyField(field: {
  name: string;
  type: string;
  options: string[] | null;
}) {
  return field.name === "Issue type" && field.type === "dropdown" &&
    !!field.options?.includes("Task") && field.options.includes("Epic");
}

export const hierarchyModes = ["tasks", "epics", "everything"] as const;
export type HierarchyMode = (typeof hierarchyModes)[number];

export function parseHierarchyMode(value: unknown): HierarchyMode {
  return value === "epics" || value === "everything" ? value : "tasks";
}

export function matchesHierarchy(task: Task, mode: HierarchyMode) {
  return (
    mode === "everything" ||
    task.issueHierarchy === (mode === "tasks" ? "task" : "epic")
  );
}
