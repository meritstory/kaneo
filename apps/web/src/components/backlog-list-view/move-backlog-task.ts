import { applyBoardReorder } from "@/components/kanban-board/apply-reorder";
import { placeMovedTask } from "@/components/kanban-board/place-moved-task";
import type { ProjectWithTasks } from "@/types/project";

// Match the API's reorder limit and leave room for PostgreSQL's next integer.
const MAX_TASK_POSITION = 2_147_483_646;

export function moveBacklogTask(
  project: ProjectWithTasks,
  activeId: string,
  overId: string,
) {
  if (activeId === overId) return null;
  const planned = project.plannedTasks;
  const sourceIndex = planned.findIndex((task) => task.id === activeId);
  const targetIndex =
    overId === "planned"
      ? planned.length - 1
      : planned.findIndex((task) => task.id === overId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex)
    return null;

  const oldPositions = new Map(
    planned.map(({ id, position }) => [id, position]),
  );
  const ordered = planned.map(({ id, position }) => ({ id, position }));
  const [moving] = ordered.splice(sourceIndex, 1);
  const index = targetIndex;
  ordered.splice(index, 0, moving);
  placeMovedTask(ordered, index);
  // Imported boards can have missing, tied, or already exhausted positions.
  // Normalize the destination if its intended order cannot be expressed as is.
  if (
    ordered.some(
      ({ position }, index) =>
        position == null ||
        position < 0 ||
        position > MAX_TASK_POSITION ||
        (index > 0 && position <= (ordered[index - 1].position ?? Infinity)),
    )
  ) {
    ordered.forEach((task, position) => {
      task.position = position;
    });
  }

  const tasks = ordered.flatMap(({ id, position }) => {
    return position === oldPositions.get(id)
      ? []
      : [{ id, position: position ?? 0 }];
  });
  if (!tasks.length) return null;

  const expectedTasks = planned.map(({ id, position, status }) => ({
    id,
    position: position ?? null,
    status,
  }));

  return { tasks, expectedTasks, project: applyBoardReorder(project, tasks) };
}
