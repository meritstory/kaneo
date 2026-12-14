import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vite-plus/test";
import { invalidateRelationTaskProject } from "./invalidate-relation-task-project";

describe("invalidateRelationTaskProject", () => {
  it("refreshes the archive total when a previously hidden child changes hierarchy", async () => {
    const client = new QueryClient();
    const key = ["tasks", "p", "archived", 1, { hierarchyMode: "tasks" }];
    client.setQueryData(key, { project: { columns: [], archivedTasks: [], issueTypeHierarchy: true }, total: 0 });
    await invalidateRelationTaskProject(client, "parent", true);
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    client.clear();
  });

  it.each(["columns", "plannedTasks", "archivedTasks"])(
    "refreshes the parent in %s without invalidating unrelated boards",
    async (location) => {
      const client = new QueryClient();
      const parent = { id: "parent" };
      client.setQueryData(["tasks", "parent-project"], {
        columns: location === "columns" ? [{ tasks: [parent] }] : [],
        plannedTasks: location === "plannedTasks" ? [parent] : [],
        archivedTasks: location === "archivedTasks" ? [parent] : [],
      });
      client.setQueryData(["tasks", "unrelated-project"], {
        columns: [{ tasks: [{ id: "other" }] }],
      });
      await invalidateRelationTaskProject(client, "parent");
      expect(
        client.getQueryState(["tasks", "parent-project"])?.isInvalidated,
      ).toBe(true);
      expect(
        client.getQueryState(["tasks", "unrelated-project"])?.isInvalidated,
      ).toBe(false);
      client.clear();
    },
  );
});
