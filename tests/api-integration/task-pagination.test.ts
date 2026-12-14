import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import * as taskController from "../../apps/api/src/task/controllers/get-tasks";
import { mockAnonymousSession, mockAuthenticatedSession } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import {
  createProjectFixture,
  createWorkspaceMember,
} from "./helpers/fixtures";
import { readErrorBody } from "./helpers/error-body";
import { restrictToProjects } from "./helpers/project-access/restrict-to-projects";

beforeEach(resetTestDatabase);
async function fixture(count = 237, publicProject = false) {
  const member = await createWorkspaceMember();
  const { project } = await createProjectFixture({
    workspaceId: member.workspace.id,
  });
  if (publicProject)
    await db
      .update(schema.projectTable)
      .set({ isPublic: true })
      .where(eq(schema.projectTable.id, project.id));
  const tasks = count
    ? await db
        .insert(schema.taskTable)
        .values(
          Array.from({ length: count }, (_, index) => ({
            id: `page-task-${String(index).padStart(4, "0")}`,
            projectId: project.id,
            title: `Task ${index}`,
            description: `Description ${index}`,
            number: index + 1,
            position: 100,
            status:
              index % 3 === 0
                ? "planned"
                : index % 3 === 1
                  ? "archived"
                  : "to-do",
            priority: index % 2 ? "high" : "low",
          })),
        )
        .returning()
    : [];
  mockAuthenticatedSession(member.user);
  const { app } = createApp();
  return { project, member, tasks, app };
}
function allTasks(board: {
  columns: { tasks: { id: string; number: number }[] }[];
  archivedTasks: { id: string; number: number }[];
  plannedTasks: { id: string; number: number }[];
}) {
  return [
    ...board.columns.flatMap((column) => column.tasks),
    ...board.archivedTasks,
    ...board.plannedTasks,
  ];
}
describe("bounded task pages", () => {
  it("bounds the default and retrieves every bucket with deterministic tied-position ordering", async () => {
    const { project, app, tasks } = await fixture();
    const first = await app.request(`/api/task/tasks/${project.id}`);
    expect(first.status).toBe(200);
    const initial = await first.json();
    expect(allTasks(initial.data)).toHaveLength(50);
    expect(initial.pagination).toMatchObject({
      page: 1,
      pageSize: 50,
      total: 237,
      totalPages: 5,
    });
    const ids = allTasks(initial.data).map((task) => task.id);
    for (let page = 2; page <= initial.pagination.totalPages; page++) {
      const response = await app.request(
        `/api/task/tasks/${project.id}?page=${page}`,
      );
      expect(response.status).toBe(200);
      const data = await response.json();
      expect(allTasks(data.data).length).toBeLessThanOrEqual(50);
      ids.push(...allTasks(data.data).map((task) => task.id));
    }
    expect(new Set(ids).size).toBe(237);
    expect(ids.sort()).toEqual(tasks.map((task) => task.id).sort());
  });

  it("counts and pages only the selected board or planned collection", async () => {
    const { project, app, tasks } = await fixture();
    for (const [scope, status] of [
      ["board", "to-do"],
      ["planned", "planned"],
    ]) {
      const expected = tasks.filter((task) => task.status === status);
      const result = await app.request(
        `/api/task/tasks/${project.id}?scope=${scope}&page=2`,
      );
      expect(result.status).toBe(200);
      const { data, pagination } = await result.json();
      expect(pagination).toMatchObject({
        total: expected.length,
        totalPages: 2,
      });
      expect(allTasks(data).map((task) => task.id)).toEqual(
        expected.slice(50).map((task) => task.id),
      );
      expect(data.archivedTasks).toEqual([]);
    }
  });

  it("orders the archive by last update then ID, and searches beyond page one", async () => {
    const { project, app, tasks } = await fixture();
    const archive = tasks.filter((task) => task.status === "archived");
    const newest = archive.at(-1)!;
    await db
      .update(schema.taskTable)
      .set({ updatedAt: new Date("2100-01-01") })
      .where(eq(schema.taskTable.id, newest.id));
    const read = async (query: string) => {
      const response = await app.request(
        `/api/task/tasks/${project.id}?scope=archived&${query}`,
      );
      expect(response.status).toBe(200);
      return response.json();
    };
    const first = await read("page=1");
    const last = await read("page=2");
    expect(first.pagination).toMatchObject({
      pageSize: 50,
      total: archive.length,
    });
    expect(
      allTasks(first.data)
        .concat(allTasks(last.data))
        .map((task) => task.id),
    ).toEqual([newest, ...archive.slice(0, -1)].map((task) => task.id));
    const late = archive[60];
    for (const search of [
      late.title.toUpperCase(),
      `${project.slug.toUpperCase()}-${late.number}`,
      `#${late.number}`,
    ]) {
      const found = await read(new URLSearchParams({ search }).toString());
      expect(found.pagination.total).toBe(1);
      expect(allTasks(found.data)[0].id).toBe(late.id);
    }
    expect((await read("search=%25")).pagination.total).toBe(0);
  });

  it("applies archive label groups and exclusions before counting", async () => {
    const { project, member, app, tasks } = await fixture();
    const label = {
      workspaceId: member.workspace.id,
      name: "Escalated",
      color: "red",
    };
    const [option] = await db
      .insert(schema.labelTable)
      .values(label)
      .returning();
    await db
      .insert(schema.labelTable)
      .values({ ...label, color: "RED", taskId: tasks[235].id });
    const archiveFilters = JSON.stringify({
      labels: [option.id],
      priority: ["low"],
      negated: ["priority"],
    });
    const response = await app.request(
      `/api/task/tasks/${project.id}?${new URLSearchParams({ scope: "archived", archiveFilters })}`,
    );
    expect(response.status).toBe(200);
    const { data, pagination } = await response.json();
    expect(pagination.total).toBe(1);
    expect(data.archivedTasks).toEqual([
      expect.objectContaining({
        id: tasks[235].id,
        labels: [expect.objectContaining({ name: "Escalated" })],
      }),
    ]);
  });

  it("uses the project subtask preference unless the archive request overrides it", async () => {
    const { project, app, tasks } = await fixture(5);
    await db
      .update(schema.projectTable)
      .set({ includeSubtasks: false })
      .where(eq(schema.projectTable.id, project.id));
    await db.insert(schema.taskRelationTable).values({
      sourceTaskId: tasks[0].id,
      targetTaskId: tasks[4].id,
      relationType: "subtask",
    });
    const path = `/api/task/tasks/${project.id}?scope=archived`;
    const hidden = await (await app.request(path)).json();
    expect(hidden.pagination.total).toBe(1);
    expect(allTasks(hidden.data).map((task) => task.id)).toEqual([tasks[1].id]);
    const visible = await (
      await app.request(`${path}&includeSubtasks=true`)
    ).json();
    expect(visible.pagination.total).toBe(2);
    expect(visible.data.archivedTasks).toContainEqual(
      expect.objectContaining({ id: tasks[4].id, isSubtask: true }),
    );
  });

  it("uses current issue types and direct parents before archive pagination", async () => {
    const { project, app, tasks } = await fixture(11, true);
    const [field] = await db.insert(schema.customFieldDefinitionTable).values({
      projectId: project.id, name: "Issue type", type: "dropdown", options: ["Epic", "Task"],
    }).returning();
    await db.insert(schema.customFieldValueTable).values([0, 1].map((i) => ({
      taskId: tasks[i].id, fieldId: field.id, value: "Epic",
    })));
    await db.insert(schema.taskRelationTable).values([
      [4, 1], [0, 4], [0, 7], [4, 7], [1, 3], [4, 2],
    ].map(([parent, child]) => ({
      sourceTaskId: tasks[parent].id, targetTaskId: tasks[child].id, relationType: "subtask",
    })).concat([{
      sourceTaskId: tasks[4].id, targetTaskId: tasks[10].id, relationType: "blocks",
    }]));
    const read = async (query: string) => {
      const response = await app.request(`/api/task/tasks/${project.id}?${query}`);
      expect(response.status).toBe(200);
      return response.json();
    };
    const archive = "scope=archived";
    const all = await read(`${archive}&hierarchyMode=everything&includeSubtasks=false`);
    expect(all.data.issueTypeHierarchy).toBe(true);
    expect(all.data.archivedTasks.map((t: { issueHierarchy: string }) => t.issueHierarchy))
      .toEqual(["epic", "task", "subtask", "task"]);
    for (const mode of ["", "&hierarchyMode=tasks&includeSubtasks=false"]) {
      const page = await read(`${archive}${mode}&limit=1&page=2`);
      expect(page.pagination).toMatchObject({ total: 2, totalPages: 2 });
      expect(page.data.archivedTasks).toMatchObject([{ id: tasks[10].id }]);
    }
    const epics = await read(`${archive}&hierarchyMode=epics&includeSubtasks=false`);
    expect(epics.data.archivedTasks).toMatchObject([{ id: tasks[1].id }]);
    expect((await read("scope=planned")).data.plannedTasks).toContainEqual(
      expect.objectContaining({ id: tasks[3].id, issueHierarchy: "task" }),
    );
    expect((await read("scope=board&limit=1")).data.columns.flatMap(
      (c: { tasks: unknown[] }) => c.tasks,
    )).toMatchObject([{ id: tasks[2].id, issueHierarchy: "subtask" }]);
    await db.update(schema.customFieldValueTable).set({ value: "Task" })
      .where(eq(schema.customFieldValueTable.taskId, tasks[0].id));
    expect((await read(archive)).data.archivedTasks).toMatchObject([{ id: tasks[10].id }]);

    const shared = await (await app.request(`/api/public-project/${project.id}`)).json();
    expect(shared).not.toHaveProperty("issueTypeHierarchy");
    for (const t of allTasks(shared)) expect(t).not.toHaveProperty("issueHierarchy");
    await db.update(schema.customFieldDefinitionTable).set({ type: "multiselect" })
      .where(eq(schema.customFieldDefinitionTable.id, field.id));
    const unconfigured = await read(`${archive}&hierarchyMode=epics&includeSubtasks=true`);
    expect(unconfigured.data.issueTypeHierarchy).toBe(false);
    expect(unconfigured.pagination.total).toBe(4);
    for (const t of unconfigured.data.archivedTasks) expect(t).not.toHaveProperty("issueHierarchy");
  });

  it("classifies cross-project parents only when the viewer can read them", async () => {
    const { project, member, app, tasks } = await fixture(2);
    const other = await createProjectFixture({ workspaceId: member.workspace.id });
    const [parent] = await db.insert(schema.taskTable).values({
      projectId: other.project.id, title: "Other parent", status: "archived",
    }).returning();
    const fields = await db.insert(schema.customFieldDefinitionTable).values(
      [project, other.project].map((p) => ({
        projectId: p.id, name: "Issue type", type: "dropdown", options: ["Task", "Epic"],
      })),
    ).returning();
    await db.insert(schema.taskRelationTable).values({
      sourceTaskId: parent.id, targetTaskId: tasks[1].id, relationType: "subtask",
    });
    const read = async () => {
      const response = await app.request(`/api/task/tasks/${project.id}?scope=archived&hierarchyMode=everything`);
      expect(response.status).toBe(200);
      return (await response.json()).data.archivedTasks;
    };
    expect(await read()).toMatchObject([{ isSubtask: true, issueHierarchy: "subtask" }]);
    await db.insert(schema.customFieldValueTable).values({
      taskId: parent.id, fieldId: fields[1].id, value: "Epic",
    });
    expect(await read()).toMatchObject([{ isSubtask: true, issueHierarchy: "task" }]);
    await restrictToProjects(member.workspace.id, member.user.id, [project.id]);
    expect(await read()).toMatchObject([{ isSubtask: false, issueHierarchy: "task" }]);
  });

  it("combines custom fields with negated date ranges without matching undated tasks", async () => {
    const { project, app, tasks } = await fixture(8);
    const [field] = await db
      .insert(schema.customFieldDefinitionTable)
      .values({ projectId: project.id, name: "Phase", type: "text" })
      .returning();
    await db
      .insert(schema.customFieldValueTable)
      .values(
        [1, 4, 7].map((index) => ({
          taskId: tasks[index].id,
          fieldId: field.id,
          value: "review",
        })),
      );
    await db
      .update(schema.taskTable)
      .set({ dueDate: new Date("2026-03-07T08:00:00Z") })
      .where(eq(schema.taskTable.id, tasks[1].id));
    await db
      .update(schema.taskTable)
      .set({ dueDate: new Date("2026-03-08T08:00:00Z") })
      .where(eq(schema.taskTable.id, tasks[4].id));
    const filters = {
      customFields: { [field.id]: ["review"] },
      dueDate: [{ before: "2026-03-08T08:00:00Z" }],
      negated: ["dueDate"],
    };
    const path = `/api/task/tasks/${project.id}?scope=archived&archiveFilters=${encodeURIComponent(JSON.stringify(filters))}`;
    const result = await (await app.request(path)).json();
    expect(result.pagination.total).toBe(1);
    expect(allTasks(result.data).map((task) => task.id)).toEqual([tasks[4].id]);
  });

  it("keeps the selected sort order within regular, archived, and planned buckets", async () => {
    const { project, app } = await fixture(8);
    const response = await app.request(
      `/api/task/tasks/${project.id}?sortBy=number&sortOrder=desc&limit=6`,
    );
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.columns).toContainEqual(
      expect.objectContaining({
        slug: "to-do",
        tasks: [
          expect.objectContaining({ number: 6 }),
          expect.objectContaining({ number: 3 }),
        ],
      }),
    );
    expect(data.archivedTasks).toEqual([
      expect.objectContaining({ number: 8 }),
      expect.objectContaining({ number: 5 }),
    ]);
    expect(data.plannedTasks).toEqual([
      expect.objectContaining({ number: 7 }),
      expect.objectContaining({ number: 4 }),
    ]);
  });

  it("applies filters and sorting before paginating and keeps labels and links with their tasks", async () => {
    const { project, member, tasks, app } = await fixture();
    const [integration] = await db
      .insert(schema.integrationTable)
      .values({ projectId: project.id, type: "github", config: "{}" })
      .returning();
    const task = tasks[235];
    await db.insert(schema.labelTable).values({
      name: "late-page-label",
      color: "red",
      workspaceId: member.workspace.id,
      taskId: task.id,
    });
    await db.insert(schema.externalLinkTable).values({
      integrationId: integration.id,
      taskId: task.id,
      resourceType: "issue",
      externalId: "235",
      url: "https://github.com/example/repo/issues/235",
      metadata: JSON.stringify({ state: "open" }),
    });
    const response = await app.request(
      `/api/task/tasks/${project.id}?priority=high&sortBy=number&sortOrder=desc&limit=1`,
    );
    const payload = await response.json();
    expect(payload.pagination).toMatchObject({
      total: 118,
      pageSize: 1,
      totalPages: 118,
    });
    const match = allTasks(payload.data)[0];
    expect(match).toMatchObject({
      id: task.id,
      number: 236,
      labels: [{ name: "late-page-label" }],
      externalLinks: [{ externalId: "235", metadata: { state: "open" } }],
    });
  });
  it("caps explicit pages at 100 and rejects invalid limits or offsets", async () => {
    const { project, app } = await fixture();
    const response = await app.request(
      `/api/task/tasks/${project.id}?limit=100`,
    );
    expect(allTasks((await response.json()).data)).toHaveLength(100);
    for (const query of [
      "limit=101",
      "limit=0",
      "page=0",
      "page=-1",
      "page=1e9",
      "page=1000001",
    ])
      expect(
        (await app.request(`/api/task/tasks/${project.id}?${query}`)).status,
      ).toBe(400);
  });
  it("rejects another workspace before returning any page", async () => {
    const { project, app } = await fixture();
    const other = await createWorkspaceMember();
    mockAuthenticatedSession(other.user);
    const response = await app.request(`/api/task/tasks/${project.id}?page=2`);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Description");
  });
  it("paginates public boards and rechecks visibility on every request", async () => {
    const { project, app } = await fixture(237, true);
    mockAnonymousSession();
    const first = await app.request(`/api/public-project/${project.id}`);
    expect(first.status).toBe(200);
    const payload = await first.json();
    expect(allTasks(payload)).toHaveLength(50);
    expect(payload.pagination.totalPages).toBe(5);
    const last = await app.request(
      `/api/public-project/${project.id}?page=3&limit=100`,
    );
    expect(last.status).toBe(200);
    expect(allTasks(await last.json())).toHaveLength(37);
    await db
      .update(schema.projectTable)
      .set({ isPublic: false })
      .where(eq(schema.projectTable.id, project.id));
    const spy = vi.spyOn(taskController, "default");
    const denied = await app.request(
      `/api/public-project/${project.id}?page=2`,
    );
    expect(denied.status).toBe(403);
    expect(spy).not.toHaveBeenCalled(); // getTasks starts here; private boards never reach it.
    spy.mockRestore();
  });
  it("validates public pagination before loading a board", async () => {
    const { project, app } = await fixture(1, true);
    mockAnonymousSession();
    const response = await app.request(
      `/api/public-project/${project.id}?limit=101`,
    );
    expect(response.status).toBe(400);
    expect(await readErrorBody(response)).toMatchObject({
      message: "Invalid task pagination or filters",
      code: "VALIDATION_ERROR",
      issues: [{ path: "query.limit", message: expect.any(String) }],
    });
  });
  it("returns empty pages and an empty project without inventing tasks", async () => {
    const { project, app } = await fixture(0);
    for (const page of [1, 10]) {
      const response = await app.request(
        `/api/task/tasks/${project.id}?page=${page}`,
      );
      const payload = await response.json();
      expect(allTasks(payload.data)).toHaveLength(0);
      expect(payload.data.columns).toHaveLength(4);
      expect(payload.pagination).toMatchObject({
        total: 0,
        totalPages: 1,
        page,
      });
    }
  });
});

it.each(["create", "delete", "move", "reorder"])(
  "changes the public pagination revision after a concurrent %s",
  async (change) => {
    const { project, app, tasks } = await fixture(237, true);
    mockAnonymousSession();
    const first = await app.request(
      `/api/public-project/${project.id}?limit=100`,
    );
    const before = (await first.json()).pagination.revision;
    expect(typeof before).toBe("string");
    const stable = await app.request(
      `/api/public-project/${project.id}?page=2&limit=100`,
    );
    expect((await stable.json()).pagination.revision).toBe(before);
    if (change === "create")
      await db.insert(schema.taskTable).values({
        id: "new-public-task",
        projectId: project.id,
        title: "new",
        number: 999,
        position: 1,
      });
    else if (change === "delete")
      await db
        .delete(schema.taskTable)
        .where(eq(schema.taskTable.id, tasks[0].id));
    else if (change === "move") {
      const { project: other } = await createProjectFixture({
        workspaceId: project.workspaceId,
      });
      await db
        .update(schema.taskTable)
        .set({ projectId: other.id })
        .where(eq(schema.taskTable.id, tasks[0].id));
    } else
      await db
        .update(schema.taskTable)
        .set({ position: 200 })
        .where(eq(schema.taskTable.id, tasks[0].id));
    const later = await app.request(
      `/api/public-project/${project.id}?page=2&limit=100`,
    );
    expect((await later.json()).pagination.revision).not.toBe(before);
  },
);

it("detects task edits between public pages regardless of sort order", async () => {
  const { app, project, tasks } = await fixture(237, true);
  mockAnonymousSession();
  const path = `/api/public-project/${project.id}?limit=100`;
  const position = (await (await app.request(path)).json()).pagination.revision;
  const title = (await (await app.request(path + "&sortBy=title")).json())
    .pagination.revision;
  await db
    .update(schema.taskTable)
    .set({ title: "ZZZ new title" })
    .where(eq(schema.taskTable.id, tasks[0].id));
  expect(
    (await (await app.request(path + "&page=2")).json()).pagination.revision,
  ).not.toBe(position);
  expect(
    (await (await app.request(path + "&page=2&sortBy=title")).json()).pagination
      .revision,
  ).not.toBe(title);
});

it.each(["label", "link", "assignee", "project", "subtask"])(
  "detects a %s edit to an earlier public page while loading a later page",
  async (change) => {
    const { app, project, tasks, member } = await fixture(2, true);
    const task = tasks[0];
    await db
      .update(schema.taskTable)
      .set({ userId: member.user.id })
      .where(eq(schema.taskTable.id, task.id));
    const [label] = await db
      .insert(schema.labelTable)
      .values({
        taskId: task.id,
        workspaceId: member.workspace.id,
        name: "Before",
        color: "red",
      })
      .returning();
    const [link] = await db
      .insert(schema.externalLinkTable)
      .values({
        taskId: task.id,
        resourceType: "pull_request",
        externalId: "1",
        url: "https://example.com/pr/1",
        metadata: JSON.stringify({ merged: false }),
      })
      .returning();
    const { project: childProject } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });
    await db
      .update(schema.projectTable)
      .set({ isPublic: true })
      .where(eq(schema.projectTable.id, childProject.id));
    const [child] = await db
      .insert(schema.taskTable)
      .values({ projectId: childProject.id, title: "Child", status: "to-do" })
      .returning();
    await db.insert(schema.taskRelationTable).values({
      sourceTaskId: task.id,
      targetTaskId: child.id,
      relationType: "subtask",
    });
    mockAnonymousSession();
    const path = `/api/public-project/${project.id}?limit=1`;
    const before = (await (await app.request(path)).json()).pagination.revision;
    expect(
      (await (await app.request(path + "&page=2")).json()).pagination.revision,
    ).toBe(before);
    if (change === "label")
      await db
        .update(schema.labelTable)
        .set({ name: "After" })
        .where(eq(schema.labelTable.id, label.id));
    if (change === "link")
      await db
        .update(schema.externalLinkTable)
        .set({ metadata: JSON.stringify({ merged: true }) })
        .where(eq(schema.externalLinkTable.id, link.id));
    if (change === "assignee")
      await db
        .update(schema.userTable)
        .set({ name: "Renamed", image: "https://example.com/avatar.png" })
        .where(eq(schema.userTable.id, member.user.id));
    if (change === "project")
      await db
        .update(schema.projectTable)
        .set({ name: "Renamed project" })
        .where(eq(schema.projectTable.id, project.id));
    if (change === "subtask")
      await db
        .update(schema.taskTable)
        .set({ status: "done" })
        .where(eq(schema.taskTable.id, child.id));
    expect(
      (await (await app.request(path + "&page=2")).json()).pagination.revision,
    ).not.toBe(before);
  },
);
