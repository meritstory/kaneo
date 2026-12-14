import type { ReactNode } from "react";
import type { DndContextProps } from "@dnd-kit/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { ShortcutTestWrapper } from "@/lib/shortcuts/shortcut-test-wrapper";
import useBacklogBulkSelectionStore from "@/store/backlog-bulk-selection";
import type { ProjectWithTasks } from "@/types/project";
import type Task from "@/types/task";
import { rollbackBoardReorder } from "@/components/kanban-board/apply-reorder";
import BacklogListView from "./index";
import { moveBacklogTask } from "./move-backlog-task";

const queryClient = new QueryClient();

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ShortcutTestWrapper>{children}</ShortcutTestWrapper>
    </QueryClientProvider>
  );
}

const { mountRow, unmountRow, renderRow, navigate } = vi.hoisted(() => ({
  mountRow: vi.fn(),
  unmountRow: vi.fn(),
  renderRow: vi.fn(),
  navigate: vi.fn(),
}));

const { captureDragHandlers, reorder } = vi.hoisted(() => ({
  captureDragHandlers: vi.fn<(props: DndContextProps) => void>(),
  reorder: vi.fn(),
}));

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const original = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...original,
    DndContext: (props: DndContextProps) => {
      captureDragHandlers(props);
      return <original.DndContext {...props} />;
    },
    DragOverlay: ({ children }: { children?: ReactNode }) => children,
  };
});

vi.mock("./backlog-task-row", async () => {
  const { useEffect } = await import("react");
  return {
    default: function MockTaskRow({ task }: { task: Task }) {
      renderRow(task.id);
      useEffect(() => {
        mountRow(task.id);
        return () => unmountRow(task.id);
      }, [task.id]);
      return <input aria-label={task.id} defaultValue={task.title} />;
    },
  };
});

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useRouter: () => ({ preloadRoute: () => Promise.resolve() }),
}));
vi.mock("@/hooks/mutations/task/use-reorder-tasks", () => ({
  useReorderTasks: () => ({ mutate: reorder, isPending: false }),
}));
vi.mock("../shared/modals/create-task-modal", () => ({
  default: ({ open, status }: { open: boolean; status: string }) =>
    open ? <div role="dialog">{status}</div> : null,
}));
vi.mock("../bulk-selection/backlog-bulk-toolbar", () => ({
  default: () => null,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: "3rdParty", init: vi.fn() },
}));

function makeTasks(status: string, count: number): Task[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${status}-${index}`,
    title: `${status} task ${index}`,
    status,
    columnId: null,
    number: index,
    description: null,
    priority: null,
    startDate: null,
    dueDate: null,
    position: index,
    createdAt: "2026-09-16T00:00:00.000Z",
    userId: null,
    assigneeId: null,
    assigneeName: null,
    projectId: "project-1",
  }));
}

const project: ProjectWithTasks = {
  id: "project-1",
  workspaceId: "workspace-1",
  name: "Imported project",
  slug: "IMP",
  icon: null,
  description: null,
  isPublic: false,
  columns: [],
  // Exact lifecycle counts catch remounts without a large DOM slowing CI.
  plannedTasks: makeTasks("planned", 2),
  archivedTasks: makeTasks("archived", 3),
};

beforeEach(() => {
  useBacklogBulkSelectionStore.setState(
    useBacklogBulkSelectionStore.getInitialState(),
  );
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("backlog row lifecycle", () => {
  it("shows planned tasks by default and clears hidden selection when changing section or page", () => {
    const { rerender } = render(<BacklogListView project={project} />, {
      wrapper: Providers,
    });
    const selection = useBacklogBulkSelectionStore.getState;
    expect(screen.queryByLabelText("archived-0")).not.toBeInTheDocument();
    act(() => selection().selectAll());
    expect([...selection().selectedTaskIds]).toEqual([
      "planned-0",
      "planned-1",
    ]);

    rerender(<BacklogListView project={project} section="archived" />);
    expect(screen.queryByLabelText("planned-0")).not.toBeInTheDocument();
    expect(selection().selectedTaskIds.size).toBe(0);
    act(() => {
      selection().selectAll();
      selection().setFocusedTask("archived-0");
    });
    expect([...selection().selectedTaskIds]).toEqual(
      project.archivedTasks.map((task) => task.id),
    );
    const nextTask = { ...project.archivedTasks[0], id: "next-page" };
    rerender(
      <BacklogListView
        section="archived"
        project={{ ...project, archivedTasks: [nextTask] }}
      />,
    );
    expect(selection().focusedTaskId).toBeNull();
    expect(selection().selectedTaskIds.size).toBe(0);
    act(() => selection().selectAll());
    expect([...selection().selectedTaskIds]).toEqual(["next-page"]);
  });

  it("keeps collapsed sections after the backlog unmounts", () => {
    const plannedToggle = () =>
      screen.getByRole("button", { name: /tasks:backlog.sections.planned/ });
    const { unmount } = render(<BacklogListView project={project} />, {
      wrapper: Providers,
    });
    fireEvent.click(plannedToggle());
    // Visiting the board unmounts the backlog.
    unmount();

    render(<BacklogListView project={project} />, { wrapper: Providers });
    expect(plannedToggle()).toHaveAttribute("aria-expanded", "false");
  });

  it("does not render the list again on selection or keyboard focus changes", () => {
    render(<BacklogListView project={project} />, {
      wrapper: Providers,
    });
    renderRow.mockClear();
    mountRow.mockClear();

    const focused = () => useBacklogBulkSelectionStore.getState().focusedTaskId;
    act(() =>
      useBacklogBulkSelectionStore.getState().toggleSelection("planned-0"),
    );
    fireEvent.keyDown(document.body, { key: "j", code: "KeyJ" });
    expect(focused()).toBe("planned-0");
    fireEvent.keyDown(document.body, { key: "ArrowDown", code: "ArrowDown" });
    expect(focused()).toBe("planned-1");
    expect(navigate).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: "Enter", code: "Enter" });
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId",
      params: {
        workspaceId: "workspace-1",
        projectId: "project-1",
        taskId: "planned-1",
      },
    });

    fireEvent.keyDown(document.body, { key: "k", code: "KeyK" });
    expect(focused()).toBe("planned-0");
    fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    expect(navigate).toHaveBeenLastCalledWith({
      to: ".",
      search: { taskId: "planned-0" },
      replace: false,
    });

    fireEvent.keyDown(document.body, { key: "x", code: "KeyX" });
    expect(
      useBacklogBulkSelectionStore.getState().selectedTaskIds.has("planned-0"),
    ).toBe(false);
    expect(renderRow).not.toHaveBeenCalled();
    expect(mountRow).not.toHaveBeenCalled();
    expect(unmountRow).not.toHaveBeenCalled();
  });

  it("preserves rows when opening task creation or receiving updated task data", () => {
    const { rerender } = render(<BacklogListView project={project} />, {
      wrapper: Providers,
    });
    const plannedRow = screen.getByLabelText("planned-0");
    mountRow.mockClear();
    fireEvent.click(
      screen.getByRole("button", { name: "tasks:backlog.addTask" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("planned");
    rerender(
      <BacklogListView
        project={{ ...project, plannedTasks: [...project.plannedTasks] }}
      />,
    );
    expect(screen.getByLabelText("planned-0")).toBe(plannedRow);
    expect(mountRow).not.toHaveBeenCalled();
    expect(unmountRow).not.toHaveBeenCalled();
  });
});

it("clears the drag state and restores task shortcuts when a drag is cancelled", () => {
  render(<BacklogListView project={project} />, { wrapper: Providers });

  const dragStart = {
    active: {
      id: "planned-0",
      data: { current: undefined },
      rect: { current: { initial: null, translated: null } },
    },
    activatorEvent: new MouseEvent("mousedown"),
  };
  act(() => {
    captureDragHandlers.mock.lastCall?.[0].onDragStart?.(dragStart);
  });
  expect(screen.getByText("planned task 0")).toBeInTheDocument();

  fireEvent.keyDown(document.body, { key: "j", code: "KeyJ" });
  const selection = useBacklogBulkSelectionStore.getState;
  expect(selection().focusedTaskId).toBeNull();

  act(() => {
    captureDragHandlers.mock.lastCall?.[0].onDragCancel?.({
      ...dragStart,
      collisions: null,
      delta: { x: 0, y: 0 },
      over: null,
    });
  });
  expect(screen.queryByText("planned task 0")).not.toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: "j", code: "KeyJ" });
  expect(selection().focusedTaskId).toBe("planned-0");
  expect(reorder).not.toHaveBeenCalled();
});

it("sends only position changes when reordering around a hidden backlog task", () => {
  const [moving, hidden, target] = makeTasks("planned", 3);
  const current = { ...project, plannedTasks: [moving, hidden, target] };
  const moved = moveBacklogTask(current, moving.id, target.id);
  expect(moved?.tasks).toEqual([{ id: moving.id, position: 3 }]);
  expect(moved?.expectedTasks).toContainEqual({
    id: hidden.id,
    position: 1,
    status: "planned",
  });
  expect(moved?.project.plannedTasks[0]).toBe(hidden);
});

it("never reorders an archive page or uses it as a drop target", () => {
  expect(moveBacklogTask(project, "archived-0", "archived-2")).toBeNull();
  expect(moveBacklogTask(project, "planned-0", "archived")).toBeNull();
  expect(moveBacklogTask(project, "planned-0", "archived-0")).toBeNull();
});

it.each([null, 2_147_483_646, 2_147_483_647])(
  "can move a backlog task after a legacy position of %s",
  (position) => {
    const [moving, task] = makeTasks("planned", 2);
    const target = { ...task, position };
    const current = { ...project, plannedTasks: [moving, target] };

    const moved = moveBacklogTask(current, moving.id, target.id);
    expect(moved?.tasks).toEqual([
      { id: target.id, position: 0 },
      { id: moving.id, position: 1 },
    ]);
    expect(moved?.project.plannedTasks.map(({ id }) => id)).toEqual([
      target.id,
      moving.id,
    ]);
    expect(
      moved && rollbackBoardReorder(moved.project, current, moved.tasks),
    ).toEqual(current);
  },
);

it("keeps the original order of tied positions when rolling back a backlog move", () => {
  const [moving, task] = makeTasks("planned", 2);
  const tied = { ...task, position: moving.position };
  const current = { ...project, plannedTasks: [moving, tied] };

  const moved = moveBacklogTask(current, moving.id, tied.id);
  expect(
    moved && rollbackBoardReorder(moved.project, current, moved.tasks),
  ).toEqual(current);
});

it("restores a negative legacy position after a planned move rolls back", () => {
  const [moving, other] = project.plannedTasks;
  const target = { ...other, position: -1 };
  const current = { ...project, plannedTasks: [target, moving] };
  const moved = moveBacklogTask(current, moving.id, target.id);
  expect(moved?.tasks).toEqual([{ id: target.id, position: 1 }]);
  expect(
    moved && rollbackBoardReorder(moved.project, current, moved.tasks),
  ).toEqual(current);
});
