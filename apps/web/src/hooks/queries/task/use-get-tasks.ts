import { hashKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext } from "react";
import type { TaskScope } from "@/fetchers/task/get-tasks";
import { BoardViewContext, TaskProjectContext } from "./use-cached-project";
import { useBoardProgress } from "./board-progress";
import { tasksQueryOptions } from "./tasks-query-options";

export function useGetTasks(
  projectId: string,
  {
    scope,
    enabled = true,
    refetchOnMount = true,
  }: {
    scope?: TaskScope;
    enabled?: boolean;
    refetchOnMount?: boolean;
  } = {},
) {
  const queryClient = useQueryClient();
  const provided = useContext(TaskProjectContext);
  const boardView = useContext(BoardViewContext);
  const useProvided =
    !scope && provided !== null && (!provided || provided.id === projectId);
  const options = tasksQueryOptions(
    queryClient,
    projectId,
    scope ?? (boardView ? "board" : "all"),
  );
  const progress = useBoardProgress(hashKey(options.queryKey));
  const query = useQuery({
    ...options,
    refetchOnMount,
    refetchOnWindowFocus: true,
    enabled: enabled && !!projectId && !useProvided,
    subscribed: !useProvided,
  });
  return {
    ...query,
    data: useProvided
      ? provided
      : (query.data ?? (query.isFetching && enabled ? progress : undefined)),
  };
}
