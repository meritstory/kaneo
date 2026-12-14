import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, retainSearchParams } from "@tanstack/react-router";
import { SquareKanbanIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import BacklogListView from "@/components/backlog-list-view";
import { BacklogScopeBar } from "@/components/backlog-list-view/backlog-scope-bar";
import { ProjectSearch } from "@/components/project/toolbar/project-search";
import {
  type BacklogSearch,
  parseBacklogSearch,
} from "@/components/backlog-list-view/backlog-search";
import { DirectoryPagination } from "@/components/admin/directory/directory-pagination";
import { BacklogToolbarActions } from "@/components/backlog-list-view/backlog-toolbar-actions";
import ProjectLayout from "@/components/common/project-layout";
import PageTitle from "@/components/page-title";
import { BoardLoadError } from "@/components/project/board-load-error";
import { TaskDisplayOptions } from "@/components/project/display/task-display-options";
import { ActiveFiltersBar } from "@/components/project/task-filters/active-filters-bar";
import { ProjectToolbar } from "@/components/project/toolbar/project-toolbar";
import { TaskCount } from "@/components/project/toolbar/task-count";
import { useProjectTaskView } from "@/components/project/toolbar/use-project-task-view";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import CreateTaskModal from "@/components/shared/modals/create-task-modal";
import TaskDetailsSheet from "@/components/task/task-details-sheet";
import { useBulkOperations } from "@/hooks/mutations/task/use-bulk-operations";
import {
  ARCHIVE_PAGE_SIZE,
  useArchivedTasks,
} from "@/hooks/queries/task/use-archived-tasks";
import { TaskProjectContext } from "@/hooks/queries/task/use-cached-project";
import { useGetTasks } from "@/hooks/queries/task/use-get-tasks";
import { taskScopeKey } from "@/hooks/queries/task/tasks-query-options";
import { useBoardSort } from "@/hooks/use-board-sort";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { sortTasks } from "@/lib/sort-tasks";
import { toast } from "@/lib/toast";
import { useUserPreferencesStore } from "@/store/user-preferences";
import type { ProjectWithTasks } from "@/types/project";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/backlog",
)({
  component: RouteComponent,
  validateSearch: parseBacklogSearch,
  search: {
    middlewares: [retainSearchParams(["returnTo", "section", "page", "q"])],
  },
});

function RouteComponent() {
  const { projectId } = Route.useParams();
  const { section = "planned" } = Route.useSearch();
  return <BacklogPage key={projectId + section} />;
}

function BacklogPage() {
  const { t } = useTranslation();
  const { projectId, workspaceId } = Route.useParams();
  const { session } = Route.useRouteContext();
  const {
    taskId,
    returnTo,
    section = "planned",
    page = 1,
    q = "",
  } = Route.useSearch();
  const archived = section === "archived";
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const planned = useGetTasks(projectId, {
    scope: "planned",
    enabled: !archived,
  });
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [isMoveAllOpen, setIsMoveAllOpen] = useState(false);
  const { bulkChangeStatus, isChangingStatus } = useBulkOperations();
  const { sort, setSort } = useBoardSort(projectId, "backlog");
  const view = useProjectTaskView({
    project: archived ? undefined : planned.data,
    projectId,
    workspaceId,
    scope: "backlog",
    serverFiltered: archived,
    hierarchyUser: session?.user.id ?? null,
  });
  const { filters } = view;

  const includeSubtasks = filters.hasIncludeSubtasksOverride
    ? filters.includeSubtasks
    : undefined;
  // The archive applies this preference only if the project opted in. Sending
  // both preferences avoids a second request to discover the project type.
  const hierarchyMode = filters.hierarchyMode;
  const previousCriteria = useRef({
    filters: filters.filters,
    includeSubtasks,
    hierarchyMode,
  });
  const criteriaChanged =
    previousCriteria.current.filters !== filters.filters ||
    previousCriteria.current.hierarchyMode !== hierarchyMode ||
    previousCriteria.current.includeSubtasks !== includeSubtasks;
  const debouncedSearch = useDebouncedValue(q, 250);
  const searchPending = q !== debouncedSearch;
  const weekStartsOn = useUserPreferencesStore((state) => state.weekStartsOn);
  const savedLabels = filters.filters.labels;
  const needsLabels =
    archived && Boolean(savedLabels?.length) && !view.labelQuery.data;
  // The picker stores every matching label ID. The archive matches by group,
  // so one representative per name/color keeps large imports out of the URL.
  const labels =
    archived && savedLabels?.length
      ? view.subjects.find((subject) => subject.id === "labels")?.selected
      : undefined;
  const archive = useArchivedTasks(projectId, {
    page,
    search: q,
    enabled:
      archived &&
      !needsLabels &&
      !searchPending &&
      !(criteriaChanged && page > 1),
    filters: archived
      ? {
          ...filters.filters,
          // An entirely deleted group must still match nothing, not every task.
          labels: labels?.length ? labels : (savedLabels?.slice(0, 1) ?? null),
        }
      : undefined,
    includeSubtasks,
    hierarchyMode,
    weekStartsOn,
  });
  const pageCount = Math.max(
    1,
    Math.ceil((archive.data?.total ?? 0) / ARCHIVE_PAGE_SIZE),
  );
  const changePage = useCallback(
    (page: number, replace = false) => {
      void navigate({
        to: ".",
        search: (prev: BacklogSearch) => ({
          ...prev,
          taskId: undefined,
          page: page > 1 ? page : undefined,
        }),
        replace,
      });
    },
    [navigate],
  );
  useEffect(() => {
    if (!archived || searchPending) return;
    if (criteriaChanged && page > 1) {
      changePage(1, true);
      return;
    }
    previousCriteria.current = { filters: filters.filters, includeSubtasks, hierarchyMode };
    if (archive.isSuccess && page > pageCount) changePage(pageCount, true);
  }, [
    archived,
    filters.filters,
    includeSubtasks,
    hierarchyMode,
    criteriaChanged,
    page,
    pageCount,
    archive.isSuccess,
    searchPending,
    changePage,
  ]);

  const query = archived ? archive : planned;
  const loadState = needsLabels ? view.labelQuery : query;
  const project = archived ? archive.data?.project : planned.data;
  const canMoveAll =
    !archived && planned.isSuccess && !planned.isFetching && !isChangingStatus;

  const handleCloseTaskSheet = useCallback(() => {
    navigate({
      to: ".",
      search: (prev: BacklogSearch) => ({ ...prev, taskId: undefined }),
      replace: true,
    });
  }, [navigate]);

  const sortedProject = useMemo(() => {
    if (archived) return archive.data?.project;
    const filteredProject = filters.filteredProject;
    if (!filteredProject || sort.field === "position") return filteredProject;
    return {
      ...filteredProject,
      plannedTasks: sortTasks(filteredProject.plannedTasks || [], sort),
    };
  }, [archived, archive.data, filters.filteredProject, sort]);

  const restrictMove = filters.hierarchyEnabled && hierarchyMode !== "everything";
  const moveCount = restrictMove ? sortedProject?.plannedTasks.length : project?.plannedTasks.length;
  const handleMoveAllPlannedToTodo = () => {
    if (!canMoveAll || !project) return;
    if (!moveCount) {
      toast.info(t("tasks:backlog.noTasksToMove"));
      return;
    }

    setIsMoveAllOpen(true);
  };

  const confirmMoveAllPlannedToTodo = async () => {
    if (!canMoveAll) return;
    setIsMoveAllOpen(false);
    const current = queryClient.getQueryData<ProjectWithTasks>(
      taskScopeKey(projectId, "planned"),
    );
    if (!current?.plannedTasks.length) return;

    const visibleIds = restrictMove
      ? new Set(sortedProject?.plannedTasks.map((task) => task.id))
      : null;
    const taskIds = (visibleIds
      ? current.plannedTasks.filter((task) => visibleIds.has(task.id) && filters.matchesDisplay(task))
      : current.plannedTasks
    ).map((task) => task.id);
    if (!taskIds.length) return;
    try {
      const { updatedCount } = await bulkChangeStatus({
        taskIds,
        status: "to-do",
      });
      toast.success(
        t("tasks:backlog.moveAllSuccess", {
          count: updatedCount,
        }),
        { icon: SquareKanbanIcon },
      );
    } catch {
      toast.error(t("tasks:bulk.moveToBoardError"));
    }
  };

  return (
    <TaskProjectContext.Provider value={project}>
      <ProjectLayout
        projectId={projectId}
        workspaceId={workspaceId}
        activeView="backlog"
        tasksReturnTo={returnTo}
        toolbar={
          <ProjectToolbar
            view={
              archived
                ? {
                    ...view,
                    filters: {
                      ...filters,
                      hierarchyEnabled: project?.issueTypeHierarchy ?? filters.hierarchyEnabled,
                      includeSubtasks: includeSubtasks ?? project?.includeSubtasks ?? true,
                    },
                  }
                : view
            }
            search={
              <ProjectSearch
                label={t(
                  archived
                    ? "tasks:backlog.archiveSearch"
                    : "tasks:backlog.plannedSearch",
                )}
                value={archived ? q : view.search}
                onChange={
                  archived
                    ? (value) =>
                        void navigate({
                          to: ".",
                          replace: true,
                          search: (prev: BacklogSearch) => ({
                            ...prev,
                            q: value || undefined,
                            page: undefined,
                            taskId: undefined,
                          }),
                        })
                    : view.setSearch
                }
              />
            }
            actions={
              !archived && (
                <BacklogToolbarActions
                  onPlan={() => setIsTaskModalOpen(true)}
                  onMoveAll={handleMoveAllPlannedToTodo}
                  moveAllDisabled={!canMoveAll}
                />
              )
            }
            display={
              <TaskDisplayOptions
                projectId={projectId}
                sort={sort}
                onSortChange={setSort}
                layout="rows"
                showSort={!archived}
              />
            }
          />
        }
        summary={
          project && (
            <TaskCount
              shown={
                archived
                  ? (archive.data?.total ?? 0)
                  : (filters.filteredProject?.plannedTasks.length ?? 0)
              }
              total={
                archived
                  ? (archive.data?.total ?? 0)
                  : project.plannedTasks.length
              }
            />
          )
        }
        filterBar={
          <ActiveFiltersBar
            subjects={view.subjects}
            onClear={filters.clearFilters}
            customFieldValues={archived ? undefined : filters.customFieldValues}
          />
        }
      >
        <PageTitle
          title={
            project
              ? t("tasks:backlog.pageTitle", { name: project.name })
              : undefined
          }
        />
        <div className="relative flex flex-col h-full min-h-0 overflow-hidden">
          <BacklogScopeBar
            section={section}
            onSectionChange={(next) => {
              if (next === section) return;
              void navigate({
                to: ".",
                search: (prev: BacklogSearch) => ({
                  ...prev,
                  section: next === "archived" ? next : undefined,
                  page: undefined,
                  q: undefined,
                  taskId: undefined,
                }),
              });
            }}
          />
          <div className="min-h-0 flex-1 overflow-hidden bg-card">
            {loadState.isError ? (
              <BoardLoadError
                title={t("tasks:backlog.loadError")}
                isRetrying={loadState.isFetching}
                onRetry={() => void loadState.refetch()}
              />
            ) : !needsLabels &&
              sortedProject &&
              !searchPending &&
              !(archived && page > pageCount) ? (
              <BacklogListView
                key={JSON.stringify([projectId, page, q, hierarchyMode])}
                project={sortedProject}
                section={section}
                hasFilters={
                  filters.hasActiveFilters ||
                  Boolean(archived ? q.trim() : view.search.trim())
                }
                disableDragDrop={
                  archived || !planned.isSuccess || sort.field !== "position"
                }
              />
            ) : (
              <div
                role="status"
                className="delayed-reveal flex h-full items-center justify-center"
              >
                <span className="sr-only">{t("common:empty.loading")}</span>
                <div aria-hidden="true" className="text-center space-y-4">
                  <div className="w-16 h-16 bg-muted rounded-lg animate-pulse mx-auto" />
                  <div className="space-y-2">
                    <div className="w-48 h-4 bg-muted rounded animate-pulse mx-auto" />
                    <div className="w-64 h-3 bg-muted rounded animate-pulse mx-auto" />
                  </div>
                </div>
              </div>
            )}
          </div>
          {archived &&
            archive.isSuccess &&
            !searchPending &&
            archive.data.total > 0 &&
            page <= pageCount && (
              <nav
                aria-label={t("common:pagination.label")}
                className="shrink-0 border-t bg-card"
              >
                <DirectoryPagination
                  page={page - 1}
                  pageCount={pageCount}
                  disabled={archive.isFetching}
                  onPageChange={(next) => changePage(next + 1)}
                  label={t("tasks:backlog.pagination", {
                    current: page,
                    total: pageCount,
                  })}
                  previousLabel={t("common:pagination.previous")}
                  nextLabel={t("common:pagination.next")}
                />
              </nav>
            )}

          <CreateTaskModal
            open={isTaskModalOpen}
            projectId={projectId}
            onClose={() => setIsTaskModalOpen(false)}
            status="planned"
          />

          <ConfirmDialog
            open={isMoveAllOpen}
            onOpenChange={setIsMoveAllOpen}
            title={t("tasks:backlog.moveAllConfirm", {
              count: moveCount ?? 0,
            })}
            confirmLabel={t("tasks:backlog.moveAll")}
            destructive={false}
            confirmDisabled={!canMoveAll || !moveCount}
            onConfirm={confirmMoveAllPlannedToTodo}
          />

          <TaskDetailsSheet
            taskId={taskId}
            projectId={projectId}
            workspaceId={workspaceId}
            onClose={handleCloseTaskSheet}
          />
        </div>
      </ProjectLayout>
    </TaskProjectContext.Provider>
  );
}
