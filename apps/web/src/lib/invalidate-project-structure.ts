import type { QueryClient } from "@tanstack/react-query";

// Column and field edits refresh metadata used by other screens. Task views
// can contain thousands of rows: mark them stale, but only fetch a mounted view.
export function invalidateProjectStructure(
  client: QueryClient,
  projectId: string,
) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["tasks", projectId] }),
    client.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[0] !== "tasks",
      refetchType: "all",
    }),
  ]);
}
