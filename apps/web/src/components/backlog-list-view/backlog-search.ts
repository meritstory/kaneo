import { parseTaskLayout } from "@/components/project/views/project-views";
import type { TaskLayout } from "@/store/user-preferences";

export type BacklogSectionId = "planned" | "archived";

export type BacklogSearch = {
  section?: "archived";
  page?: number;
  q?: string;
  taskId?: string;
  returnTo?: TaskLayout;
};

export function parseBacklogSearch(
  search: Record<string, unknown>,
): BacklogSearch {
  const archived = search.section === "archived";
  const page =
    typeof search.page === "string" && /^\d+$/.test(search.page)
      ? Number(search.page)
      : search.page;
  const query =
    typeof search.q === "string" ||
    typeof search.q === "number" ||
    typeof search.q === "boolean"
      ? String(search.q).slice(0, 256)
      : undefined;
  return {
    section: archived ? "archived" : undefined,
    page:
      archived &&
      typeof page === "number" &&
      Number.isInteger(page) &&
      page > 1 &&
      page <= 1_000_000
        ? page
        : undefined,
    q: archived ? query || undefined : undefined,
    taskId: typeof search.taskId === "string" ? search.taskId : undefined,
    returnTo: parseTaskLayout(search.returnTo),
  };
}
