import { useSyncExternalStore } from "react";
import type { TaskCollection } from "@/fetchers/task/get-tasks";

const progress = new Map<string, TaskCollection>();
const listeners = new Set<() => void>();

export function setBoardProgress(
  key: string,
  board: TaskCollection | undefined,
) {
  if (board) progress.set(key, board);
  else if (!progress.delete(key)) return;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBoardProgress(key: string) {
  return useSyncExternalStore(subscribe, () => progress.get(key));
}
