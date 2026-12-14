import { useMemo, useState } from "react";
import { useFilterSubjects } from "@/components/project/task-filters/use-filter-subjects";
import { useTaskFilterOptions } from "@/components/project/task-filters/use-task-filter-options";
import { useDescriptionMatches } from "@/hooks/queries/task/use-description-matches";
import { useTaskFiltersWithLabelsSupport } from "@/hooks/use-task-filters-with-labels-support";
import type { BoardFilters } from "@/lib/task-filters/board-filters";
import type { ProjectWithTasks } from "@/types/project";
import { isHierarchyField } from "@/lib/task-filters/issue-hierarchy";
import { scopeTasks } from "./scope-tasks";

const NO_IGNORED_FILTERS: ReadonlyArray<keyof BoardFilters> = [];
const BACKLOG_IGNORED_FILTERS: ReadonlyArray<keyof BoardFilters> = ["status"];

export type TaskViewScope = "board" | "backlog" | "schedule";

export type ProjectTaskView = ReturnType<typeof useProjectTaskView>;

export function useProjectTaskView({
  project,
  projectId,
  workspaceId,
  scope,
  serverFiltered = false,
  hierarchyUser,
}: {
  project: ProjectWithTasks | null | undefined;
  projectId: string;
  workspaceId: string;
  scope: TaskViewScope;
  serverFiltered?: boolean;
  // Undefined leaves calendar and plugin views on their existing controls.
  hierarchyUser?: string | null;
}) {
  const ignore =
    scope === "backlog" ? BACKLOG_IGNORED_FILTERS : NO_IGNORED_FILTERS;
  const [search, setSearch] = useState("");
  const descriptionSearch = useDescriptionMatches(
    projectId,
    project,
    serverFiltered ? "" : search,
    scope === "backlog" ? "planned" : "board",
  );
  const options = useTaskFilterOptions(projectId, workspaceId);
  const hierarchyEnabled = hierarchyUser !== undefined && (project?.issueTypeHierarchy ??
    (serverFiltered && options.customFields.some(isHierarchyField)));
  const filters = useTaskFiltersWithLabelsSupport(
    project,
    projectId,
    search,
    descriptionSearch.ids,
    ignore,
    serverFiltered,
    hierarchyEnabled,
    hierarchyUser,
  );
  const tasks = useMemo(
    () =>
      scopeTasks(project, scope).filter(filters.matchesDisplay),
    [project, scope, filters.matchesDisplay],
  );
  const subjects = useFilterSubjects({
    controls: filters,
    options,
    columns: project?.columns,
    tasks,
    showStatus: scope !== "backlog",
  });

  return {
    search,
    setSearch,
    descriptionSearch,
    filters,
    subjects,
    labelQuery: options.labelQuery,
  };
}
