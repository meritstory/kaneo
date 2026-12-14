import {
  hashKey,
  type QueryClient,
  type QueryKey,
  queryOptions,
} from "@tanstack/react-query";
import getTasks, { type TaskScope } from "@/fetchers/task/get-tasks";
import { markBoardCacheChanged } from "@/lib/board-cache-version";
import { setBoardProgress } from "./board-progress";
import { shareBoardTasks } from "./share-board-tasks";

export function taskScopeKey(projectId: string, scope: TaskScope) {
  // Board drag/drop writes this canonical board cache directly.
  return scope === "board" ? ["tasks", projectId] : ["tasks", projectId, scope];
}

// React Query reuses a pending initial request on invalidation. If a mutation
// changed membership while we were loading, repeat just that read once.
export async function readTaskCollection<T>(
  client: QueryClient,
  key: QueryKey,
  signal: AbortSignal,
  read: (firstLoad: boolean) => Promise<T>,
): Promise<T> {
  if (client.getQueryData(key) !== undefined) return read(false);
  const hash = hashKey(key);
  let invalidated = false;
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.query.queryHash !== hash) return;
    if (event.type === "updated" && event.action.type === "invalidate")
      invalidated = true;
    if (
      event.type === "removed" ||
      (event.type === "updated" && event.query.state.fetchStatus === "idle")
    ) {
      unsubscribe();
      if (
        invalidated &&
        event.type === "updated" &&
        event.action.type === "success"
      )
        queueMicrotask(() => {
          if (!signal.aborted && client.getQueryData(key) !== undefined)
            void client.invalidateQueries({ queryKey: key, exact: true });
        });
    }
  });
  try {
    return await read(true);
  } catch (error) {
    unsubscribe();
    throw error;
  }
}

export function tasksQueryOptions(
  queryClient: QueryClient,
  projectId: string,
  scope: TaskScope = "board",
) {
  const queryKey = taskScopeKey(projectId, scope);
  const progressKey = hashKey(queryKey);
  return queryOptions({
    queryKey,
    structuralSharing: shareBoardTasks,
    queryFn: async ({ signal }) => {
      if (scope === "board") markBoardCacheChanged(queryClient, projectId);
      const clearProgress = () => setBoardProgress(progressKey, undefined);
      signal.addEventListener("abort", clearProgress, { once: true });
      try {
        return await readTaskCollection(
          queryClient,
          queryKey,
          signal,
          (firstLoad) =>
            getTasks(
              projectId,
              signal,
              firstLoad
                ? (board) => {
                    if (!signal.aborted) setBoardProgress(progressKey, board);
                  }
                : undefined,
              scope,
            ),
        );
      } finally {
        signal.removeEventListener("abort", clearProgress);
        if (!signal.aborted) clearProgress();
      }
    },
  });
}
