import {
  isPluginLayoutId,
  parsePluginLayoutId,
} from "@/lib/plugins/plugin-layout-id";
import {
  type BoardLayout,
  PLUGIN_VIEW_PATH,
  PROJECT_ROUTE_PATHS,
  type ProjectRoute,
  type ProjectView,
} from "./project-views";

export function viewLocation(
  route: ProjectRoute,
  workspaceId: string,
  projectId: string,
  {
    currentView,
    layout,
  }: { currentView?: ProjectView; layout?: BoardLayout } = {},
) {
  if (isPluginLayoutId(route)) {
    const plugin = parsePluginLayoutId(route);
    return {
      to: PLUGIN_VIEW_PATH,
      params: {
        workspaceId,
        projectId,
        pluginId: plugin?.pluginId ?? "",
        viewId: plugin?.viewId ?? "",
      },
    };
  }
  if (route === "backlog") {
    return {
      to: PROJECT_ROUTE_PATHS.backlog,
      params: { workspaceId, projectId },
      // Entering Backlog (including a project switch) starts on Planned.
      // Explicitly clear fields that same-page task sheet links retain.
      search:
        currentView === "backlog"
          ? undefined
          : {
              returnTo: currentView,
              section: undefined,
              page: undefined,
              q: undefined,
            },
    };
  }
  if (route === "board" && layout) {
    return {
      to: PROJECT_ROUTE_PATHS.board,
      params: { workspaceId, projectId },
      search: { layout },
    };
  }
  return {
    to: PROJECT_ROUTE_PATHS[route],
    params: { workspaceId, projectId },
  };
}
