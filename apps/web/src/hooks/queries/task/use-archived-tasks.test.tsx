import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { useArchivedTasks } from "./use-archived-tasks";

const load = vi.hoisted(() => vi.fn());
vi.mock("@/fetchers/task/get-tasks", () => ({
  getArchivedTasks: load,
  ARCHIVE_PAGE_SIZE: 50,
}));
afterEach(cleanup);

it("does not fetch an inactive archive or keep old pages when paging and searching", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  load.mockImplementation(async (_projectId, page, query) => ({
    project: { archivedTasks: [{ id: query.search || String(page) }] },
    total: 130,
  }));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const initialProps: { page: number; enabled: boolean; search?: string } = {
    page: 1,
    enabled: false,
  };
  const { result, rerender } = renderHook(
    (options: typeof initialProps) => useArchivedTasks("p", options),
    { initialProps, wrapper },
  );
  expect(load).not.toHaveBeenCalled();
  rerender({ page: 1, enabled: true });
  await waitFor(() =>
    expect(result.current.data?.project.archivedTasks).toEqual([{ id: "1" }]),
  );
  rerender({ page: 2, enabled: true });
  await waitFor(() =>
    expect(result.current.data?.project.archivedTasks).toEqual([{ id: "2" }]),
  );
  rerender({ page: 1, enabled: true, search: "late" });
  await waitFor(() =>
    expect(result.current.data?.project.archivedTasks).toEqual([
      { id: "late" },
    ]),
  );
  await waitFor(() =>
    expect(
      client
        .getQueriesData({ queryKey: ["tasks", "p", "archived"] })
        .map(([, value]) => value),
    ).toEqual([result.current.data]),
  );
  expect(
    load.mock.calls.map(([, page, query]) => [page, query.search]),
  ).toEqual([
    [1, undefined],
    [2, undefined],
    [1, "late"],
  ]);
});
