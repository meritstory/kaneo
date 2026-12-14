import type { QueryClient } from "@tanstack/react-query";
import { cachedTaskProject } from "@/lib/task-collection-key";

/** A hierarchy-filtered archive may gain a child that was not on its current page. */
export function invalidateRelationTaskProject(
  queryClient: QueryClient,
  taskId: string,
  hierarchyChanged = false,
) {
  return queryClient.invalidateQueries({
    queryKey: ["tasks"],
    predicate: ({ state }) => {
      const project = cachedTaskProject(state.data);
      if (hierarchyChanged && project?.issueTypeHierarchy) return true;
      return Boolean(
        project?.columns.some((column) =>
          column.tasks.some((task) => task.id === taskId),
        ) ||
        project?.plannedTasks?.some((task) => task.id === taskId) ||
        project?.archivedTasks?.some((task) => task.id === taskId),
      );
    },
  });
}
