import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Link,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { ShortcutTestWrapper } from "@/lib/shortcuts/shortcut-test-wrapper";
import type { ProjectWithTasks } from "@/types/project";
import type Task from "@/types/task";
import { Route } from "./backlog";

const api = vi.hoisted(() => ({ planned: vi.fn(), archive: vi.fn() }));
vi.mock("@/fetchers/task/get-tasks", () => ({
  ARCHIVE_PAGE_SIZE: 50,
  default: api.planned,
  getArchivedTasks: api.archive,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: "3rdParty", init: vi.fn() },
}));
vi.mock("@/components/common/project-layout", () => ({
  default: ({
    children,
    toolbar,
  }: PropsWithChildren<{ toolbar: ReactNode }>) => (
    <>
      {toolbar}
      {children}
    </>
  ),
}));
vi.mock("@/components/project/toolbar/project-toolbar", () => ({
  ProjectToolbar: ({ search, view }: { search: ReactNode; view: { filters: { setHierarchyMode: (mode: string) => void } } }) => <>{search}<button onClick={() => view.filters.setHierarchyMode("epics")}>Epics only</button></>,
}));
vi.mock("@/components/page-title", () => ({ default: () => null }));
vi.mock("@/components/settings/confirm-dialog", () => ({
  ConfirmDialog: () => null,
}));
vi.mock("@/components/shared/modals/create-task-modal", () => ({
  default: () => null,
}));
vi.mock("@/components/bulk-selection/backlog-bulk-toolbar", () => ({
  default: () => null,
}));
vi.mock("@/hooks/mutations/task/use-bulk-operations", () => ({
  useBulkOperations: () => ({}),
}));
vi.mock("@/components/task/task-details-sheet", () => ({
  default: ({ taskId, onClose }: { taskId?: string; onClose: () => void }) =>
    taskId ? <button onClick={onClose}>Close {taskId}</button> : null,
}));
vi.mock("@/components/backlog-list-view/backlog-task-row", () => ({
  default: ({ task }: { task: Task }) => (
    <Link to="." search={{ taskId: task.id }}>
      {task.title}
    </Link>
  ),
}));
vi.mock("@/components/project/toolbar/use-project-task-view", async () => {
  const { useState } = await import("react");
  const filters = {};
  return {
    useProjectTaskView: ({ project }: { project?: ProjectWithTasks }) => {
      const [hierarchyMode, setHierarchyMode] = useState("tasks");
      return { search: "", subjects: [], filters: { filters, filteredProject: project, hierarchyMode, setHierarchyMode, hierarchyEnabled: true } };
    },
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("opens only Planned by default, then pages and searches Archived without losing the sheet's place", async () => {
  const planned = {
    id: "planned",
    title: "Plan tomorrow",
    status: "planned",
  } as Task;
  const tasks = Array.from(
    { length: 51 },
    (_, n) =>
      ({
        id: String(n + 1),
        title: n === 4 ? "Old invoice" : `Archived ${n + 1}`,
        status: "archived",
      }) as Task,
  );
  const project = {
    id: "p",
    workspaceId: "w",
    slug: "PRJ",
    name: "Project",
    columns: [],
    plannedTasks: [planned],
    archivedTasks: [],
  };
  api.planned.mockResolvedValue(project);
  api.archive.mockImplementation(
    async (_projectId, page: number, query: { search?: string }) => {
      const matching = query.search
        ? tasks.filter((task) =>
            task.title.toLowerCase().includes(query.search!.toLowerCase()),
          )
        : tasks;
      return {
        project: {
          ...project,
          plannedTasks: [],
          archivedTasks: matching.slice((page - 1) * 50, page * 50),
        },
        total: matching.length,
      };
    },
  );
  const root = createRootRoute();
  const page = Route.update({
    getParentRoute: () => root,
    path: "/dashboard/workspace/$workspaceId/project/$projectId/backlog",
  } as never);
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({
      initialEntries: [
        "/dashboard/workspace/w/project/p/backlog?returnTo=list",
      ],
    }),
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  vi.stubGlobal("scrollTo", vi.fn());
  render(
    <QueryClientProvider client={client}>
      <ShortcutTestWrapper>
        <RouterProvider router={router} />
      </ShortcutTestWrapper>
    </QueryClientProvider>,
  );
  await act(() => router.load());
  expect(await screen.findByText("Plan tomorrow")).toBeVisible();
  expect(api.planned.mock.calls.every((call) => call[3] === "planned")).toBe(
    true,
  );
  expect(api.archive).not.toHaveBeenCalled();

  fireEvent.click(
    screen.getByRole("button", { name: "tasks:backlog.sections.archived" }),
  );
  expect(await screen.findByText("Archived 50")).toBeVisible();
  expect(screen.queryByText("Archived 51")).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "common:pagination.next" }),
  );
  fireEvent.click(await screen.findByText("Archived 51"));
  fireEvent.click(await screen.findByRole("button", { name: "Close 51" }));
  await waitFor(() =>
    expect(router.state.location.search).toMatchObject({
      section: "archived",
      page: 2,
      returnTo: "list",
    }),
  );
  expect(screen.queryByText("Old invoice")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Epics only" }));
  await waitFor(() => expect(api.archive).toHaveBeenCalledWith("p", 1, expect.objectContaining({ hierarchyMode: "epics" }), expect.anything()));
  expect(api.archive.mock.calls.some(([, page, query]) => page === 2 && query.hierarchyMode === "epics")).toBe(false);

  fireEvent.click(
    screen.getByRole("button", { name: "tasks:backlog.archiveSearch" }),
  );
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "invoice" },
  });
  await waitFor(() => expect(api.archive).toHaveBeenCalledWith("p", 1, expect.objectContaining({ hierarchyMode: "epics", search: "invoice" }), expect.anything()));
  await waitFor(() => expect(screen.getByText("Old invoice")).toBeVisible());
  expect(screen.queryByText("Archived 51")).not.toBeInTheDocument();
  expect(router.state.location.search).toMatchObject({
    section: "archived",
    q: "invoice",
  });
  expect(router.state.location.search).not.toHaveProperty("page", 2);
  expect(
    screen.getByRole("button", { name: "common:pagination.next" }),
  ).toBeDisabled();
  fireEvent.click(
    screen.getByRole("button", { name: "tasks:backlog.sections.planned" }),
  );
  expect(await screen.findByText("Plan tomorrow")).toBeVisible();
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
});
