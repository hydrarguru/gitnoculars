import type { RepoStatus } from "../shared/types";

export const PRIMARY_BUTTON =
	"inline-flex items-center justify-center gap-1.5 rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";

export const SECONDARY_BUTTON =
	"inline-flex items-center justify-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";

export const SMALL_BUTTON =
	"inline-flex items-center justify-center gap-1 rounded border border-neutral-300 bg-white px-2 py-1 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";

export const ROW_FOCUS =
	"focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";

export const FOCUS_RING =
	"focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";

export function syncTone(status: RepoStatus): "neutral" | "warning" | "info" {
	if ((status.behind ?? 0) > 0) return "warning";
	if ((status.ahead ?? 0) > 0) return "info";
	return "neutral";
}
