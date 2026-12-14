import type { ProjectWithTasks } from "@/types/project";
import type { QueryKey } from "@tanstack/react-query";

// Archived queries wrap the project with a total. Other task keys, such as
// description search results, do not contain a project at all.
export function cachedTaskProject(data: unknown): ProjectWithTasks | undefined {
  if (!data || typeof data !== "object") return;
  const project = "project" in data ? data.project : data;
  if (project && typeof project === "object" && "columns" in project)
    return project as ProjectWithTasks;
}

// The board is patched in place. These collections have their own membership,
// ordering and (for archived tasks) page boundaries; refetch them on changes.
export function isSecondaryTaskCollection({
  queryKey,
}: {
  queryKey: QueryKey;
}) {
  const scope = queryKey[2];
  return (
    queryKey[0] === "tasks" &&
    (scope === "planned" || scope === "archived" || scope === "all")
  );
}
