import type { ChangeSummary, ChangedFile, RepoStatus } from "../shared/types";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function daysAgo(count: number): string {
	return `${count} ${count === 1 ? "day" : "days"} ago`;
}

export function relativeTime(timestampMs: number | null, nowMs: number = Date.now()): string {
	if (timestampMs === null || !Number.isFinite(timestampMs)) return "never";

	const elapsed = Math.max(0, nowMs - timestampMs);
	if (elapsed < MINUTE_MS) return "just now";
	if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)} min ago`;
	if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)} hr ago`;
	return daysAgo(Math.floor(elapsed / DAY_MS));
}

export function changeSummaryLabel(changes: ChangeSummary): string {
	return changes.total === 0 ? "clean" : `${changes.total} changed`;
}

export function changeBreakdown(changes: ChangeSummary): string {
	const parts: string[] = [];
	if (changes.staged > 0) parts.push(`${changes.staged} staged`);
	if (changes.modified > 0) parts.push(`${changes.modified} modified`);
	if (changes.untracked > 0) parts.push(`${changes.untracked} untracked`);
	if (changes.conflicted > 0) parts.push(`${changes.conflicted} conflicted`);
	return parts.length > 0 ? parts.join(" · ") : "No uncommitted changes";
}

export function aheadBehindLabel(
	status: Pick<RepoStatus, "upstream" | "ahead" | "behind">,
): string {
	if (status.upstream === null) return "no upstream";
	return `↑${status.ahead ?? 0} ↓${status.behind ?? 0}`;
}

export function branchLabel(status: Pick<RepoStatus, "branch" | "detached" | "head">): string {
	if (status.detached) return status.head === null ? "detached" : status.head.slice(0, 7);
	return status.branch ?? "—";
}

export function fileStatusLetter(file: ChangedFile): string {
	if (file.kind === "untracked") return "?";
	if (file.kind === "conflicted") return "U";
	return file.indexStatus !== "." ? file.indexStatus : file.workingStatus;
}

export function filePathLabel(file: ChangedFile): string {
	return file.origPath === undefined ? file.path : `${file.origPath} → ${file.path}`;
}

export type SortMode = "name" | "attention";

export interface RepoSortRow {
	name: string;
	status?: RepoStatus | null;
	hasError?: boolean;
	favourite?: boolean;
}

const ATTENTION = {
	error: 0,
	behind: 1,
	dirty: 2,
	ahead: 3,
	clean: 4,
	unknown: 5,
} as const;

export function attentionRank(row: RepoSortRow): number {
	if (row.hasError === true) return ATTENTION.error;

	const status = row.status;
	if (status === null || status === undefined) return ATTENTION.unknown;
	if ((status.behind ?? 0) > 0) return ATTENTION.behind;
	if (status.changes.total > 0) return ATTENTION.dirty;
	if ((status.ahead ?? 0) > 0) return ATTENTION.ahead;
	return ATTENTION.clean;
}

function byName(a: RepoSortRow, b: RepoSortRow): number {
	return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

export function sortRepos<T extends RepoSortRow>(rows: readonly T[], mode: SortMode): T[] {
	return [...rows].sort((a, b) => {
		const pinned = Number(b.favourite === true) - Number(a.favourite === true);
		if (pinned !== 0) return pinned;
		if (mode === "attention") {
			const rank = attentionRank(a) - attentionRank(b);
			if (rank !== 0) return rank;
		}
		return byName(a, b);
	});
}
