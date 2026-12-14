import { sql, type SQLWrapper } from "drizzle-orm";
import { taskTable } from "../database/schema";
import { projectAccessCondition } from "../project-access/project-access-condition";

// A dropdown stores its selected option as plain text. If definitions share
// a name, use the first matching field in display order.
export function issueTypeFieldId(projectId: string | SQLWrapper) {
  return sql<string | null>`(
    select f.id from custom_field_definition f
    where f.project_id = ${projectId} and f.name = 'Issue type'
      and f.type = 'dropdown' and f.options @> '["Task","Epic"]'::jsonb
    order by f.position, f.id limit 1
  )`;
}

export function taskHierarchy(
  fieldId: string,
  projectId: string,
  workspaceId: string,
  userId?: string,
) {
  const visibleParent = sql`from task_relation r
    join task p on p.id = r.source_task_id
    join project pp on pp.id = p.project_id
    where r.target_task_id = ${taskTable.id} and r.relation_type = 'subtask'
      and pp.workspace_id = ${workspaceId}
      and ${userId ? projectAccessCondition(userId, sql`pp.id`) : sql`pp.id = ${projectId}`}`;
  const epic = sql<boolean>`exists (select 1 from custom_field_value v
    where v.task_id = ${taskTable.id} and v.field_id = ${fieldId} and v.value = 'Epic')`;
  const nonEpicParent = sql<boolean>`exists (select 1 ${visibleParent}
    and not exists (select 1 from custom_field_value v
      where v.task_id = p.id and v.value = 'Epic' and v.field_id =
        case when pp.id = ${projectId} then ${fieldId} else ${issueTypeFieldId(sql`pp.id`)} end))`;
  return {
    epic,
    task: sql<boolean>`not ${epic} and not ${nonEpicParent}`,
    isSubtask: sql<boolean>`exists (select 1 ${visibleParent})`,
    classification: sql<"epic" | "task" | "subtask">`case when ${epic} then 'epic'
      when ${nonEpicParent} then 'subtask' else 'task' end`,
  };
}
