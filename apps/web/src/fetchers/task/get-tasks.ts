import { client } from "@kaneo/libs";
import type { InferRequestType, InferResponseType } from "hono/client";
import { HttpError } from "@/lib/http-error";
import { loadBoardPages, loadTaskPages } from "./load-board-pages";

type Endpoint = (typeof client)["task"]["tasks"][":projectId"]["$get"];
type TaskQuery = InferRequestType<Endpoint>["query"];
export type TaskCollection = InferResponseType<Endpoint, 200>["data"];
export type TaskScope = "all" | "board" | "planned";
export const ARCHIVE_PAGE_SIZE = 50;

function pageLoader(projectId: string, query: TaskQuery, signal?: AbortSignal) {
  return async (page: number, relatedPage?: number) => {
    const response = await client.task.tasks[":projectId"].$get(
      {
        param: { projectId },
        query: {
          ...query,
          page: String(page),
          ...(relatedPage ? { relatedPage: String(relatedPage) } : {}),
        },
      },
      { init: { signal } },
    );
    if (!response.ok)
      throw new HttpError(response.status, "Failed to fetch tasks");
    return response.json();
  };
}

async function getTasks(
  projectId: string,
  signal?: AbortSignal,
  onProgress?: (board: TaskCollection) => void,
  scope: TaskScope = "all",
) {
  return loadBoardPages(
    pageLoader(
      projectId,
      {
        limit: "100",
        ...(scope === "all" ? {} : { scope }),
      },
      signal,
    ),
    signal,
    onProgress,
  );
}

export function getArchivedTasks(
  projectId: string,
  page: number,
  query: Pick<TaskQuery, "search" | "archiveFilters" | "includeSubtasks" | "hierarchyMode">,
  signal?: AbortSignal,
) {
  return loadTaskPages(
    pageLoader(
      projectId,
      { ...query, scope: "archived", limit: String(ARCHIVE_PAGE_SIZE) },
      signal,
    ),
    { page, signal },
  );
}
export default getTasks;
