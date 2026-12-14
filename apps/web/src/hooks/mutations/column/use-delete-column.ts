import { useMutation, useQueryClient } from "@tanstack/react-query";
import deleteColumn from "@/fetchers/column/delete-column";
import { invalidateProjectStructure } from "@/lib/invalidate-project-structure";

export function useDeleteColumn() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id }: { id: string; projectId: string }) => deleteColumn(id),
    onSuccess: (_column, { projectId }) =>
      invalidateProjectStructure(queryClient, projectId),
  });
}
