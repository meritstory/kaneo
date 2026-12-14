import {
  and,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  customFieldValueTable,
  labelTable,
  taskTable,
} from "../database/schema";
import { z } from "../openapi";
import { projectAccessCondition } from "../project-access/project-access-condition";
import type { TaskReadDatabase } from "./bounded-read";

const values = z.array(z.string().max(512)).max(500);
const dateRange = z
  .object({
    from: z.iso.datetime().optional(),
    before: z.iso.datetime().optional(),
  })
  .refine((range) => range.from || range.before);
const dates = z.array(dateRange.nullable()).max(100);
const filtersSchema = z.object({
  priority: values.optional(),
  assignee: values.optional(),
  labels: values.optional(),
  dueDate: dates.optional(),
  startDate: dates.optional(),
  customFields: z.record(z.string().max(128), values).optional(),
  negated: values.optional(),
});
export type ArchiveFilters = z.infer<typeof filtersSchema>;

export const archiveFiltersQuery = z
  .string()
  .max(32768)
  .transform((raw, ctx) => {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid archive filter JSON" });
      return z.NEVER;
    }
  })
  .pipe(filtersSchema)
  .openapi({
    type: "string",
    description:
      "JSON object of archive filters. priority, assignee, labels and negated are string arrays. customFields maps field IDs to allowed values. startDate and dueDate accept arrays of UTC ranges with inclusive from and exclusive before, or null for missing dates. Values within a filter are alternatives; all active filters must match.",
  });

export function archiveFilterConditions(
  db: TaskReadDatabase,
  filters: ArchiveFilters,
  workspaceId: string,
  userId: string,
) {
  const conditions: SQL[] = [];
  const add = (field: string, match: SQL) =>
    conditions.push(filters.negated?.includes(field) ? not(match) : match);
  if (filters.priority?.length)
    add("priority", inArray(taskTable.priority, filters.priority));
  if (filters.assignee?.length)
    add(
      "assignee",
      inArray(sql<string>`coalesce(${taskTable.userId}, '')`, filters.assignee),
    );
  for (const field of ["startDate", "dueDate"] as const) {
    const ranges = filters[field];
    if (!ranges?.length) continue;
    const column = taskTable[field];
    if (filters.negated?.includes(field)) conditions.push(isNotNull(column));
    const matches = ranges.map((range) =>
      range === null
        ? isNull(column)
        : and(
            range.from ? gte(column, new Date(range.from)) : undefined,
            range.before ? lt(column, new Date(range.before)) : undefined,
          ),
    );
    add(field, or(...matches)!);
  }
  if (filters.labels?.length) {
    const selected = alias(labelTable, "selected_label");
    const source = alias(taskTable, "label_source_task");
    // Label groups are shared by name and color. Only expand IDs visible to this user.
    const visibleSource = db
      .select({ id: source.id })
      .from(source)
      .where(
        and(
          eq(source.id, selected.taskId),
          projectAccessCondition(userId, source.projectId),
        ),
      );
    const groupMatch = db
      .select({ id: labelTable.id })
      .from(labelTable)
      .innerJoin(
        selected,
        and(
          eq(selected.name, labelTable.name),
          sql`lower(${selected.color}) = lower(${labelTable.color})`,
        ),
      )
      .where(
        and(
          eq(labelTable.taskId, taskTable.id),
          eq(selected.workspaceId, workspaceId),
          inArray(selected.id, filters.labels),
          or(isNull(selected.taskId), exists(visibleSource)),
        ),
      );
    add("labels", exists(groupMatch));
  }
  for (const [fieldId, allowed] of Object.entries(filters.customFields ?? {})) {
    if (!allowed.length) continue;
    const values = allowed.filter(Boolean);
    const match = db
      .select({ id: customFieldValueTable.id })
      .from(customFieldValueTable)
      .where(
        and(
          eq(customFieldValueTable.taskId, taskTable.id),
          eq(customFieldValueTable.fieldId, fieldId),
          inArray(customFieldValueTable.value, values),
        ),
      );
    add(`customField:${fieldId}`, exists(match));
  }
  return conditions;
}
