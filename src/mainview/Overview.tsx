import { useCallback, useEffect, useRef, useState } from "react";
import type { AppFailure, RepoId, RepoRef, RepoStatus } from "../shared/types";
import { api } from "./api";
import {
	aheadBehindLabel,
	branchLabel,
	changeBreakdown,
	changeSummaryLabel,
	relativeTime,
	sortRepos,
	type RepoSortRow,
	type SortMode,
} from "./format";
import { Badge, Spinner } from "./StatusBadge";

interface RowState {
	loading: boolean;
	status?: RepoStatus;
	error?: AppFailure;
}

interface Row extends RepoSortRow {
	repo: RepoRef;
	state: RowState;
	fetchError?: AppFailure;
}

const STATUS_CONCURRENCY = 3;

const PRIMARY_BUTTON =
	"inline-flex items-center justify-center gap-1.5 rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";
const SECONDARY_BUTTON =
	"inline-flex items-center justify-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";
const SMALL_BUTTON =
	"inline-flex items-center justify-center gap-1 rounded border border-neutral-300 bg-white px-2 py-1 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";
const ROW_FOCUS =
	"focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";

async function forEachWithLimit<T>(
	items: readonly T[],
	limit: number,
	task: (item: T) => Promise<void>,
): Promise<void> {
	let next = 0;
	const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
		for (;;) {
			const index = next;
			next += 1;
			const item = items[index];
			if (item === undefined) return;
			await task(item);
		}
	});
	await Promise.all(workers);
}

function changeTone(status: RepoStatus): "success" | "warning" | "danger" {
	if (status.changes.conflicted > 0) return "danger";
	return status.changes.total > 0 ? "warning" : "success";
}

function syncTone(status: RepoStatus): "neutral" | "warning" | "info" {
	if ((status.behind ?? 0) > 0) return "warning";
	if ((status.ahead ?? 0) > 0) return "info";
	return "neutral";
}

export function Overview({ onOpenRepo }: { onOpenRepo: (repo: RepoRef) => void }) {
	const [repos, setRepos] = useState<RepoRef[] | null>(null);
	const [statuses, setStatuses] = useState<Record<RepoId, RowState>>({});
	const [fetchErrors, setFetchErrors] = useState<Record<RepoId, AppFailure>>({});
	const [fetchingRows, setFetchingRows] = useState<Record<RepoId, boolean>>({});
	const [initialLoading, setInitialLoading] = useState(true);
	const [adding, setAdding] = useState(false);
	const [fetchingAll, setFetchingAll] = useState(false);
	const [sortMode, setSortMode] = useState<SortMode>("name");
	const [listError, setListError] = useState<string | null>(null);
	const [actionError, setActionError] = useState<string | null>(null);
	const [fetchSummary, setFetchSummary] = useState<string | null>(null);

	const reposRef = useRef<RepoRef[] | null>(null);
	const rowTokens = useRef(new Map<RepoId, number>());

	const loadStatus = useCallback(async (repo: RepoRef) => {
		const token = (rowTokens.current.get(repo.id) ?? 0) + 1;
		rowTokens.current.set(repo.id, token);
		setStatuses((previous) => ({
			...previous,
			[repo.id]: { loading: true, status: previous[repo.id]?.status },
		}));

		const result = await api.getStatus(repo.id);
		if (rowTokens.current.get(repo.id) !== token) return;

		setStatuses((previous) => ({
			...previous,
			[repo.id]: result.ok
				? { loading: false, status: result.value }
				: { loading: false, error: result.error },
		}));
	}, []);

	const refreshStatuses = useCallback(
		async (list: readonly RepoRef[]) => {
			setStatuses((previous) => {
				const next: Record<RepoId, RowState> = {};
				for (const repo of list) {
					next[repo.id] = { loading: true, status: previous[repo.id]?.status };
				}
				return next;
			});
			await forEachWithLimit(list, STATUS_CONCURRENCY, loadStatus);
		},
		[loadStatus],
	);

	const refreshAll = useCallback(async () => {
		setInitialLoading(true);
		const listed = await api.listRepos();
		if (!listed.ok) {
			setListError(listed.error.message);
			setInitialLoading(false);
			return;
		}

		setListError(null);
		setFetchErrors({});
		setFetchSummary(null);
		reposRef.current = listed.value;
		setRepos(listed.value);
		setInitialLoading(false);
		await refreshStatuses(listed.value);
	}, [refreshStatuses]);

	useEffect(() => {
		void refreshAll();
	}, [refreshAll]);

	useEffect(() => {
		const onFocus = () => {
			const list = reposRef.current;
			if (list !== null) void refreshStatuses(list);
		};
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [refreshStatuses]);

	async function handleAddRepo() {
		setActionError(null);
		setAdding(true);
		try {
			const picked = await api.pickRepoFolder();
			if (!picked.ok) {
				setActionError(picked.error.message);
				return;
			}

			let firstError: string | null = null;
			for (const path of picked.value) {
				const added = await api.addRepo(path);
				if (!added.ok && firstError === null) firstError = added.error.message;
			}
			setActionError(firstError);
			await refreshAll();
		} finally {
			setAdding(false);
		}
	}

	async function handleRemoveRepo(id: RepoId) {
		setActionError(null);
		const removed = await api.removeRepo(id);
		if (!removed.ok) setActionError(removed.error.message);
		await refreshAll();
	}

	async function handleFetchRepo(repo: RepoRef) {
		setFetchingRows((previous) => ({ ...previous, [repo.id]: true }));
		const fetched = await api.fetchRepo(repo.id);
		setFetchingRows((previous) => ({ ...previous, [repo.id]: false }));

		if (fetched.ok) {
			setFetchErrors((previous) => {
				const next = { ...previous };
				delete next[repo.id];
				return next;
			});
		} else {
			setFetchErrors((previous) => ({ ...previous, [repo.id]: fetched.error }));
		}

		await loadStatus(repo);
	}

	async function handleFetchAll() {
		setActionError(null);
		setFetchingAll(true);
		const list = reposRef.current ?? [];
		setFetchingRows(Object.fromEntries(list.map((repo) => [repo.id, true])));
		try {
			const result = await api.fetchAll();
			const failures = result.results.filter((outcome) => !outcome.ok);
			const nextErrors: Record<RepoId, AppFailure> = {};
			for (const failure of failures) {
				if (failure.error !== undefined) nextErrors[failure.id] = failure.error;
			}
			setFetchErrors(nextErrors);
			setFetchSummary(
				failures.length > 0
					? `${failures.length} of ${result.results.length} fetches failed`
					: null,
			);
			if (result.error !== undefined) setActionError(result.error.message);
			await refreshStatuses(reposRef.current ?? []);
		} finally {
			setFetchingAll(false);
			setFetchingRows({});
		}
	}

	const rows: Row[] = (repos ?? []).map((repo) => {
		const state = statuses[repo.id] ?? { loading: true };
		const fetchError = fetchErrors[repo.id];
		return {
			repo,
			state,
			fetchError,
			name: repo.name,
			status: state.status,
			hasError: fetchError !== undefined || state.error !== undefined,
		};
	});
	const sortedRows = sortRepos(rows, sortMode);

	return (
		<div className="min-h-screen">
			<header className="sticky top-0 z-10 border-b border-neutral-200 bg-white/95 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/95">
				<div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
					<div className="flex items-baseline gap-2">
						<h1 className="text-lg font-semibold tracking-tight">Gitnoculars</h1>
						{repos !== null && (
							<span className="text-xs text-neutral-500 dark:text-neutral-400">
								{repos.length} {repos.length === 1 ? "repository" : "repositories"}
							</span>
						)}
					</div>

					<div className="ml-auto flex flex-wrap items-center gap-2">
						<label className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
							Sort
							<select
								value={sortMode}
								onChange={(event) => setSortMode(event.target.value as SortMode)}
								className="rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs font-medium text-neutral-700 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 focus-visible:outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:focus-visible:ring-blue-400"
							>
								<option value="name">Name</option>
								<option value="attention">Needs attention</option>
							</select>
						</label>
						<button
							type="button"
							className={PRIMARY_BUTTON}
							onClick={() => void handleAddRepo()}
							disabled={adding}
						>
							{adding && <Spinner label="Adding repository" />}
							Add repo
						</button>
						<button
							type="button"
							className={SECONDARY_BUTTON}
							onClick={() => void handleFetchAll()}
							disabled={fetchingAll || repos === null}
						>
							{fetchingAll && <Spinner label="Fetching all repositories" />}
							{fetchingAll ? "Fetching…" : "Fetch all"}
						</button>
						<button
							type="button"
							className={SECONDARY_BUTTON}
							onClick={() => void refreshAll()}
							disabled={initialLoading}
						>
							Refresh
						</button>
					</div>
				</div>
			</header>

			<main className="mx-auto max-w-6xl px-5 py-4">
				{(listError !== null || actionError !== null || fetchSummary !== null) && (
					<div className="mb-3 space-y-2">
						{listError !== null && (
							<div
								role="alert"
								className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
							>
								<p className="min-w-0 flex-1 break-words">{listError}</p>
								<button
									type="button"
									className="rounded border border-red-300 px-2 py-1 text-xs font-medium hover:bg-red-100 focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:outline-none dark:border-red-800 dark:hover:bg-red-900"
									onClick={() => void refreshAll()}
								>
									Retry
								</button>
							</div>
						)}
						{actionError !== null && (
							<div
								role="alert"
								className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm break-words text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
							>
								{actionError}
							</div>
						)}
						{fetchSummary !== null && (
							<div
								role="status"
								className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
							>
								{fetchSummary}
							</div>
						)}
					</div>
				)}

				{repos === null && initialLoading && (
					<div className="flex items-center gap-2 py-8 text-sm text-neutral-500 dark:text-neutral-400">
						<Spinner label="Loading repositories" />
						Loading repositories…
					</div>
				)}

				{repos !== null && repos.length === 0 && (
					<div className="flex flex-col items-center rounded-xl border border-dashed border-neutral-300 px-6 py-16 text-center dark:border-neutral-700">
						<h2 className="text-base font-medium">No repositories yet</h2>
						<p className="mt-1 max-w-sm text-sm text-neutral-500 dark:text-neutral-400">
							Add a folder inside a git work tree to watch its branch, changes, and sync state.
						</p>
						<button
							type="button"
							className={`${PRIMARY_BUTTON} mt-5`}
							onClick={() => void handleAddRepo()}
							disabled={adding}
						>
							{adding && <Spinner label="Adding repository" />}
							Add repo
						</button>
					</div>
				)}

				{repos !== null && repos.length > 0 && (
					<div className="space-y-1.5">
						{sortedRows.map(({ repo, state, fetchError }) => {
							const status = state.status;
							const errorMessage = fetchError?.message ?? state.error?.message;
							const isFetching = fetchingRows[repo.id] === true;

							return (
								<div
									key={repo.id}
									onClick={() => onOpenRepo(repo)}
									className={`grid cursor-pointer gap-x-4 gap-y-1.5 rounded-lg border border-neutral-200 bg-white px-4 py-2.5 transition-colors hover:border-neutral-300 hover:bg-neutral-50 sm:grid-cols-[minmax(0,1.8fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_minmax(0,1fr)_auto] sm:items-center dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-neutral-700 dark:hover:bg-neutral-800/60`}
								>
									<div className="min-w-0">
										<div className="flex items-center gap-2">
											<button
												type="button"
												onClick={(event) => {
													event.stopPropagation();
													onOpenRepo(repo);
												}}
												className={`max-w-full truncate rounded text-left text-sm font-semibold ${ROW_FOCUS}`}
											>
												{repo.name}
											</button>
										</div>
										<p
											className="truncate font-mono text-xs text-neutral-500 dark:text-neutral-400"
											title={repo.path}
										>
											{repo.path}
										</p>
									</div>

									<div className="flex min-w-0 items-center gap-1.5">
										<span
											className="truncate text-sm text-neutral-600 dark:text-neutral-300"
											title={status?.branch ?? undefined}
										>
											{status === undefined ? "—" : branchLabel(status)}
										</span>
										{status?.detached === true && <Badge tone="warning">detached</Badge>}
									</div>

									<div className="min-w-0">
										{status === undefined ? (
											<span className="text-sm text-neutral-400 dark:text-neutral-500">—</span>
										) : (
											<Badge tone={changeTone(status)} title={changeBreakdown(status.changes)}>
												{changeSummaryLabel(status.changes)}
											</Badge>
										)}
									</div>

									<div className="min-w-0">
										{status === undefined ? (
											<p className="text-sm text-neutral-400 dark:text-neutral-500">—</p>
										) : (
											<>
												<Badge
													tone={syncTone(status)}
													title={status.upstream ?? "No upstream branch"}
												>
													{aheadBehindLabel(status)}
												</Badge>
												<p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
													Fetched {relativeTime(status.lastFetch)}
												</p>
											</>
										)}
									</div>

									<div className="flex items-center justify-end gap-2">
										{state.loading && <Spinner label={`Loading status for ${repo.name}`} />}
										<button
											type="button"
											className={SMALL_BUTTON}
											title={`Fetch ${repo.name}`}
											aria-label={`Fetch ${repo.name}`}
											disabled={isFetching}
											onClick={(event) => {
												event.stopPropagation();
												void handleFetchRepo(repo);
											}}
										>
											{isFetching && <Spinner label={`Fetching ${repo.name}`} />}
											{isFetching ? "Fetching" : "Fetch"}
										</button>
										<button
											type="button"
											className="rounded px-1.5 py-1 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100 dark:focus-visible:ring-blue-400"
											aria-label={`Remove ${repo.name}`}
											title={`Remove ${repo.name}`}
											onClick={(event) => {
												event.stopPropagation();
												void handleRemoveRepo(repo.id);
											}}
										>
											Remove
										</button>
									</div>

									{errorMessage !== undefined && (
										<p className="min-w-0 text-xs break-words text-red-700 sm:col-span-5 dark:text-red-400">
											{errorMessage}
										</p>
									)}
								</div>
							);
						})}
					</div>
				)}
			</main>
		</div>
	);
}
