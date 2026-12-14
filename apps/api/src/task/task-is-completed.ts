import { sql } from "drizzle-orm";
import { columnTable, taskTable } from "../database/schema";

// Completion belongs to the task's workflow, even when its parent is elsewhere.
export const taskIsCompleted = sql<boolean>`exists (
  select 1 from ${columnTable}
  where ${columnTable.projectId} = ${taskTable.projectId}
    and ${columnTable.slug} = ${taskTable.status}
    and ${columnTable.isFinal} = true
)`;

// Archive counts as finished work in relation rows and parent progress, but
// must not trigger workflow actions such as generating a recurring task.
export const relatedTaskIsCompleted = sql<boolean>`(${taskTable.status} = 'archived' or ${taskIsCompleted})`;
