import { hashKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { useParams } from "@tanstack/react-router";
import type { ProjectWithTasks } from "@/types/project";
import type { TaskCollection } from "@/fetchers/task/get-tasks";
import { useBoardProgress } from "./board-progress";
import { tasksQueryOptions } from "./tasks-query-options";

// null means there is no scoped route; undefined means its query is loading.
export const TaskProjectContext = createContext<
  TaskCollection | undefined | null
>(null);
export const BoardViewContext = createContext(false);

export function useCachedProject<T = ProjectWithTasks>(
  select?: (project: ProjectWithTasks) => T,
) {
  const { projectId = "" } = useParams({ strict: false });
  const queryClient = useQueryClient();
  const project = useContext(TaskProjectContext);
  const boardView = useContext(BoardViewContext);
  const all = queryClient.getQueryState(["tasks", projectId, "all"]);
  const scope =
    !boardView && (all?.data !== undefined || all?.fetchStatus === "fetching")
      ? "all"
      : "board";
  const options = tasksQueryOptions(queryClient, projectId, scope);
  const progress = useBoardProgress(hashKey(options.queryKey));
  const { data } = useQuery({
    ...options,
    subscribed: project === null,
    enabled: false,
    placeholderData: progress,
    select,
  });
  if (project === null) return data;
  return project && (select ? select(project) : (project as T));
}
