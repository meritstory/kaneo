import type { HierarchyMode } from "@/lib/task-filters/issue-hierarchy";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, addWeeks, parseISO, startOfWeek, type Day } from "date-fns";
import { getArchivedTasks } from "@/fetchers/task/get-tasks";
import type { BoardFilters } from "@/lib/task-filters/board-filters";
import { parseDateCondition } from "@/lib/task-filters/date-condition";
import { DUE_DATE_FILTER_VALUES } from "@/lib/task-filters/due-date-filter-values";
import { readTaskCollection } from "./tasks-query-options";

export { ARCHIVE_PAGE_SIZE } from "@/fetchers/task/get-tasks";

type ArchiveOptions = {
  page: number;
  search?: string;
  enabled?: boolean;
  filters?: BoardFilters;
  includeSubtasks?: boolean;
  hierarchyMode?: HierarchyMode;
  weekStartsOn?: Day;
};

type Range = { from?: string; before?: string } | null;

// Translate local calendar days to UTC at the client. A day crossing a DST
// transition is not always 24 hours, and browser/server zones may differ.
function dateRanges(values: string[], weekStartsOn: Day, today: Date): Range[] {
  return values.flatMap<Range>((value) => {
    if (value === "noDate" || value === DUE_DATE_FILTER_VALUES.noDueDate)
      return [null];
    if (
      value === DUE_DATE_FILTER_VALUES.dueThisWeek ||
      value === DUE_DATE_FILTER_VALUES.dueNextWeek
    ) {
      const start = startOfWeek(
        value === DUE_DATE_FILTER_VALUES.dueThisWeek
          ? today
          : addWeeks(today, 1),
        { weekStartsOn },
      );
      return [
        { from: start.toISOString(), before: addWeeks(start, 1).toISOString() },
      ];
    }
    const condition = parseDateCondition(value);
    if (!condition) return [];
    const start = parseISO(condition.date);
    if (condition.operator === "before")
      return [{ before: start.toISOString() }];
    if (condition.operator === "after")
      return [{ from: addDays(start, 1).toISOString() }];
    const end = condition.end ? parseISO(condition.end) : start;
    return [
      { from: start.toISOString(), before: addDays(end, 1).toISOString() },
    ];
  });
}

function encodeArchiveFilters(filters: BoardFilters, weekStartsOn: Day) {
  const active: Record<string, unknown> = {};
  for (const field of ["assignee", "priority", "labels"] as const)
    if (filters[field]?.length) active[field] = filters[field];
  for (const field of ["startDate", "dueDate"] as const) {
    const values = filters[field];
    if (values?.length)
      active[field] = dateRanges(values, weekStartsOn, new Date());
  }
  if (
    filters.customFields &&
    Object.values(filters.customFields).some((values) => values.length)
  )
    active.customFields = filters.customFields;
  if (!Object.keys(active).length) return undefined;
  if (filters.negated?.length) active.negated = filters.negated;
  return JSON.stringify(active);
}

export function useArchivedTasks(
  projectId: string,
  {
    page,
    search,
    enabled = true,
    filters,
    includeSubtasks,
    hierarchyMode,
    weekStartsOn = 0,
  }: ArchiveOptions,
) {
  const client = useQueryClient();
  const query = {
    hierarchyMode,
    search: search?.trim() || undefined,
    archiveFilters: filters
      ? encodeArchiveFilters(filters, weekStartsOn)
      : undefined,
    includeSubtasks:
      includeSubtasks === undefined
        ? undefined
        : includeSubtasks
          ? ("true" as const)
          : ("false" as const),
  };
  const queryKey = ["tasks", projectId, "archived", page, query];
  return useQuery({
    queryKey,
    enabled: !!projectId && enabled,
    // Keep only the current page; Back/Next should never retain the archive.
    subscribed: enabled,
    gcTime: 0,
    refetchOnMount: true,
    queryFn: ({ signal }) =>
      readTaskCollection(client, queryKey, signal, () =>
        getArchivedTasks(projectId, page, query, signal),
      ),
  });
}
