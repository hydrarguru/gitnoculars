import type { ChangeSummary } from "./types";

export function trackedChangeCount(changes: ChangeSummary): number {
	return changes.total - changes.untracked;
}
