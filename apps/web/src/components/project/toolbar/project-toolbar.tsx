import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { hierarchyModes } from "@/lib/task-filters/issue-hierarchy";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { DisplaySection } from "@/components/project/display/display-section";
import { DisplayMenu } from "@/components/project/display/display-menu";
import { FilterMenu } from "@/components/project/task-filters/filter-menu";
import { useFilterShortcuts } from "@/components/project/task-filters/use-filter-shortcuts";
import { ProjectSearch } from "./project-search";
import type { ProjectTaskView } from "./use-project-task-view";

type ProjectToolbarProps = {
  view: ProjectTaskView;
  display: ReactNode;
  actions?: ReactNode;
  search?: ReactNode;
};

export function ProjectToolbar({
  view,
  display,
  actions,
  search,
}: ProjectToolbarProps) {
  const { t } = useTranslation();
  const includeSubtasksId = useId();
  useFilterShortcuts(view.subjects, view.filters.clearFilters);

  return (
    <>
      {actions && (
        <>
          {actions}
          <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        </>
      )}
      {search ?? (
        <ProjectSearch value={view.search} onChange={view.setSearch} />
      )}
      <FilterMenu
        subjects={view.subjects}
        activeCount={view.filters.activeFilterCount}
      />
      <DisplayMenu>
        {view.filters.hierarchyEnabled ? (
          <DisplaySection>
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-muted-foreground">
                {t("tasks:display.show")}
              </legend>
              {hierarchyModes.map((mode) => (
                <label key={mode} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name={includeSubtasksId}
                    checked={view.filters.hierarchyMode === mode}
                    onChange={() => view.filters.setHierarchyMode(mode)}
                  />
                  {t(`tasks:display.${mode}`)}
                </label>
              ))}
            </fieldset>
          </DisplaySection>
        ) : (
        <DisplaySection>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={includeSubtasksId} className="text-sm">
              {t("tasks:display.includeSubtasks")}
            </label>
            <Switch
              id={includeSubtasksId}
              checked={view.filters.includeSubtasks}
              onCheckedChange={view.filters.setIncludeSubtasks}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!view.filters.hasIncludeSubtasksOverride}
            onClick={() => view.filters.setIncludeSubtasks(null)}
          >
            {t("tasks:display.useProjectDefault")}
          </Button>
        </DisplaySection>
        )}
        {display}
      </DisplayMenu>
    </>
  );
}
