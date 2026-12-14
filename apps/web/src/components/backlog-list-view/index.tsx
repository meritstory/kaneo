import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  MouseSensor,
  TouchSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { snapCenterToCursor } from "@dnd-kit/modifiers";
import { Clock, Flag } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { priorityColorsTaskCard } from "@/constants/priority-colors";
import { useReorderTasks } from "@/hooks/mutations/task/use-reorder-tasks";
import { useBoardMoveQueue } from "@/components/kanban-board/use-board-move-queue";
import { markBoardCacheChanged } from "@/lib/board-cache-version";
import { toast } from "@/lib/toast";
import { useTaskViewShortcuts } from "@/components/project/task-view-keys/use-task-view-shortcuts";
import { useCollapsedSections } from "@/hooks/use-collapsed-sections";
import { cn } from "@/lib/cn";
import useBacklogBulkSelectionStore from "@/store/backlog-bulk-selection";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import type { ProjectWithTasks } from "@/types/project";
import BacklogBulkToolbar from "../bulk-selection/backlog-bulk-toolbar";
import CreateTaskModal from "../shared/modals/create-task-modal";
import BacklogSection from "./backlog-section";
import BacklogTaskRow from "./backlog-task-row";
import type { BacklogSectionId } from "./backlog-search";
import { taskScopeKey } from "@/hooks/queries/task/tasks-query-options";
import { moveBacklogTask } from "./move-backlog-task";

type BacklogListViewProps = {
  project: ProjectWithTasks;
  section?: BacklogSectionId;
  hasFilters?: boolean;
  disableDragDrop?: boolean;
};

function BacklogListView({
  project,
  section = "planned",
  hasFilters = false,
  disableDragDrop = false,
}: BacklogListViewProps) {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const { mutate: reorder, isPending: isReordering } = useReorderTasks();
  const queryClient = useQueryClient();
  const setAvailableTasks = useBacklogBulkSelectionStore(
    (state) => state.setAvailableTasks,
  );
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const [overPlanned, setOverPlanned] = useState(false);
  const { isExpanded, toggleSection } = useCollapsedSections(
    project.id,
    "backlog",
  );
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const archived = section === "archived";
  const draggable = !archived && !disableDragDrop;
  const tasks = archived ? project.archivedTasks : project.plannedTasks;
  const expanded = archived || isExpanded("planned");
  const taskIds = useMemo(() => tasks.map((task) => task.id), [tasks]);
  useLayoutEffect(() => {
    setAvailableTasks(expanded ? taskIds : []);
  }, [setAvailableTasks, expanded, taskIds]);
  useLayoutEffect(() => () => setAvailableTasks([]), [setAvailableTasks]);

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 200,
        tolerance: 8,
      },
    }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id);
  };

  const projectId = project.id;

  const isFetching =
    useIsFetching({
      queryKey: taskScopeKey(projectId, "planned"),
      exact: true,
    }) > 0;
  const { queueMove } = useBoardMoveQueue({
    projectId,
    waiting: isReordering || isFetching,
    disabled: !draggable,
    onMove: ({ activeId, overId }, onSettled) => {
      const key = taskScopeKey(projectId, "planned");
      const current = queryClient.getQueryData<ProjectWithTasks>(key);
      const moved = current && moveBacklogTask(current, activeId, overId);
      if (!current || !moved) {
        onSettled();
        return;
      }

      for (const task of moved.tasks)
        markBoardCacheChanged(queryClient, projectId, task.id);
      queryClient.setQueryData(key, moved.project);
      reorder(
        {
          projectId,
          scope: "planned",
          tasks: moved.tasks,
          expectedTasks: moved.expectedTasks,
          previousBoard: current,
        },
        { onSettled: (_result, error) => onSettled(Boolean(error)) },
      );
    },
    onCancel: () => toast.error(t("tasks:board.reorderFailed")),
  });

  const moveTask = (activeId: string, overId: string) =>
    queueMove({ activeId, overId });

  const resetDrag = () => {
    setActiveId(null);
    setOverPlanned(false);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    resetDrag();
    if (over) moveTask(active.id.toString(), over.id.toString());
  };

  useTaskViewShortcuts({
    layout: "list",
    selection: useBacklogBulkSelectionStore,
    getGroups: () => [{ id: section, taskIds, collapsed: !expanded }],
    project,
    enabled: activeId === null,
    canMove: draggable,
    onMove: moveTask,
    onToggleGroup: archived ? undefined : toggleSection,
    onToggleAllGroups: archived ? undefined : () => toggleSection("planned"),
  });

  const openPlannedTaskModal = useCallback(() => {
    setIsTaskModalOpen(true);
  }, []);

  const activeTask =
    activeId == null ? undefined : tasks.find((task) => task.id === activeId);
  const emptyLabel = hasFilters
    ? t("tasks:filterBar.noMatches")
    : t("tasks:backlog.noTasksInSection", {
        section: t(`tasks:backlog.sections.${section}`).toLowerCase(),
      });

  return (
    <DndContext
      sensors={draggable ? sensors : []}
      accessibility={{
        screenReaderInstructions: {
          draggable: t("tasks:board.keyboardInstructions"),
        },
      }}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={({ over }) => setOverPlanned(over !== null)}
      onDragEnd={handleDragEnd}
      onDragCancel={resetDrag}
      modifiers={[snapCenterToCursor]}
    >
      <div className="w-full h-full overflow-auto bg-muted/20">
        {archived ? (
          <div className="bg-card">
            {tasks.map((task) => (
              <BacklogTaskRow key={task.id} task={task} disableDragDrop />
            ))}
            {tasks.length === 0 && (
              <p
                role="status"
                className="px-4 py-8 text-center text-sm text-muted-foreground"
              >
                {emptyLabel}
              </p>
            )}
          </div>
        ) : (
          <BacklogSection
            sectionId="planned"
            title={t("tasks:backlog.sections.planned")}
            icon={Clock}
            tasks={tasks}
            isExpanded={expanded}
            showDropIndicator={activeId !== null && overPlanned}
            onToggle={toggleSection}
            onAddTask={openPlannedTaskModal}
            emptyLabel={emptyLabel}
            disableDragDrop={!draggable}
          />
        )}
      </div>

      <DragOverlay dropAnimation={reduceMotion ? null : undefined}>
        {activeTask && (
          <div className="bg-card border border-border rounded-lg shadow-lg p-2 max-w-[200px] cursor-grabbing">
            <div className="flex items-center gap-2">
              <div className="flex-shrink-0">
                <Flag
                  className={cn(
                    "w-3 h-3",
                    priorityColorsTaskCard[
                      activeTask.priority as keyof typeof priorityColorsTaskCard
                    ],
                  )}
                />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {project?.slug}-{activeTask.number}
                  </span>
                  <span className="text-xs text-foreground truncate">
                    {activeTask.title}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </DragOverlay>

      <CreateTaskModal
        open={isTaskModalOpen}
        projectId={project?.id}
        onClose={() => setIsTaskModalOpen(false)}
        status="planned"
      />

      <BacklogBulkToolbar />
    </DndContext>
  );
}

export default BacklogListView;
