import { useCallback, useEffect, useRef, useState } from "react";
import type {
	AppFailure,
	MenuAction,
	OpenTarget,
	RepoId,
	RepoRef,
	RepoStatus,
} from "../shared/types";
import { api, onFetchDone, onFetchProgress } from "./api";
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
import { mapWithConcurrency } from "../shared/concurrency";
import { Icon } from "./Icon";
import {
	AUTO_FETCH_INTERVAL_MS,
	POLL_INTERVAL_MS,
	shouldAutoFetch,
	shouldPoll,
	shouldRunOnFocus,
} from "./polling";
import {
	readAutoFetch,
	readLastRepoId,
	readSortMode,
	readViewMode,
	writeAutoFetch,
	writeLastRepoId,
	writeSortMode,
	writeViewMode,
	type ViewMode,
} from "./preferences";
import { RemoveButton } from "./RemoveButton";
import { Badge, Spinner } from "./StatusBadge";
import {
	NOTICE_ERROR,
	NOTICE_WARNING,
	PRIMARY_BUTTON,
	SECONDARY_BUTTON,
	SELECT_FIELD,
	SMALL_BUTTON,
	syncTone,
} from "./ui";

interface RowState {
	loading: boolean;
	status?: RepoStatus;
	error?: AppFailure;
}

interface Row extends RepoSortRow {
	repo: RepoRef;
	state: RowState;
	fetchError?: AppFailure;
	favourite: boolean;
}

const STATUS_CONCURRENCY = 3;

interface FetchProgressState {
	phase: string;
	percent: number | null;
}

function changeTone(status: RepoStatus): "success" | "warning" | "danger" {
	if (status.changes.conflicted > 0) return "danger";
	return status.changes.total > 0 ? "warning" : "success";
}

const ICON_BUTTON =
	"inline-flex size-6 shrink-0 items-center justify-center rounded-[4px] text-muted transition-colors duration-(--dur-micro) hover:bg-paper-3 hover:text-ink";

function FavouriteButton({ repo, onToggle }: { repo: RepoRef; onToggle: () => void }) {
	return (
		<button
			type="button"
			aria-pressed={repo.favourite}
			aria-label={repo.favourite ? `Unpin ${repo.name}` : `Pin ${repo.name} to the top`}
			title={repo.favourite ? `Unpin ${repo.name}` : `Pin ${repo.name} to the top`}
			className={`${ICON_BUTTON} ${repo.favourite ? "text-warning" : ""}`}
			onClick={(event) => {
				event.stopPropagation();
				onToggle();
			}}
		>
			<Icon name="star" filled={repo.favourite} className="size-4" />
		</button>
	);
}

function OpenButtons({ repo, onOpen }: { repo: RepoRef; onOpen: (target: OpenTarget) => void }) {
	return (
		<span className="flex shrink-0 items-center gap-0.5">
			<button
				type="button"
				className={ICON_BUTTON}
				title={`Open ${repo.name} in your editor`}
				aria-label={`Open ${repo.name} in your editor`}
				onClick={(event) => {
					event.stopPropagation();
					onOpen("editor");
				}}
			>
				<Icon name="editor" className="size-3.5" />
			</button>
			<button
				type="button"
				className={ICON_BUTTON}
				title={`Reveal ${repo.name} in the file manager`}
				aria-label={`Reveal ${repo.name} in the file manager`}
				onClick={(event) => {
					event.stopPropagation();
					onOpen("fileManager");
				}}
			>
				<Icon name="reveal" className="size-3.5" />
			</button>
		</span>
	);
}

function RowActions({
	repo,
	loading,
	fetching,
	progress,
	onFetch,
	onRemove,
}: {
	repo: RepoRef;
	loading: boolean;
	fetching: boolean;
	progress?: FetchProgressState;
	onFetch: () => void;
	onRemove: () => void;
}) {
	return (
		<div className="flex items-center justify-end gap-1">
			{loading && <Spinner label={`Loading status for ${repo.name}`} />}
			<button
				type="button"
				className={SMALL_BUTTON}
				title={`Fetch ${repo.name}`}
				aria-label={`Fetch ${repo.name}`}
				disabled={fetching}
				onClick={(event) => {
					event.stopPropagation();
					onFetch();
				}}
			>
				{fetching ? (
					progress?.percent != null ? (
						<span
							role="progressbar"
							aria-label={`Fetching ${repo.name}: ${progress.phase}`}
							aria-valuenow={progress.percent}
							aria-valuemin={0}
							aria-valuemax={100}
							className="h-1.5 w-8 overflow-hidden rounded-full bg-rule-2"
						>
							<span
								className="block h-full rounded-full bg-accent"
								style={{ width: `${progress.percent}%` }}
							/>
						</span>
					) : (
						<Spinner label={progress === undefined ? `Fetching ${repo.name}` : progress.phase} />
					)
				) : (
					<Icon name="download" className="size-3.5" />
				)}
				{fetching ? "Fetching" : "Fetch"}
			</button>
			<RemoveButton name={repo.name} small onConfirm={onRemove} />
		</div>
	);
}

interface OverviewProps {
	onOpenRepo: (repo: RepoRef) => void;
	menuAction: MenuAction | null;
	onMenuActionHandled: () => void;
}

export function Overview({ onOpenRepo, menuAction, onMenuActionHandled }: OverviewProps) {
	const [repos, setRepos] = useState<RepoRef[] | null>(null);
	const [statuses, setStatuses] = useState<Record<RepoId, RowState>>({});
	const [fetchErrors, setFetchErrors] = useState<Record<RepoId, AppFailure>>({});
	const [fetchingRows, setFetchingRows] = useState<Record<RepoId, boolean>>({});
	const [initialLoading, setInitialLoading] = useState(true);
	const [adding, setAdding] = useState(false);
	const [fetchingAll, setFetchingAll] = useState(false);
	const [sortMode, setSortMode] = useState<SortMode>(readSortMode);
	const [viewMode, setViewMode] = useState<ViewMode>(readViewMode);
	const [listError, setListError] = useState<string | null>(null);
	const [actionError, setActionError] = useState<string | null>(null);
	const [fetchSummary, setFetchSummary] = useState<string | null>(null);
	const [fetchProgress, setFetchProgress] = useState<Record<RepoId, FetchProgressState>>({});
	const [fetchAllFinished, setFetchAllFinished] = useState(0);
	const [autoFetch, setAutoFetch] = useState(readAutoFetch);

	const reposRef = useRef<RepoRef[] | null>(null);
	const rowTokens = useRef(new Map<RepoId, number>());
	const lastRefreshAt = useRef(0);
	const restoredLastRepo = useRef(false);
	const handledMenuAction = useRef<MenuAction | null>(null);
	const pollInFlight = useRef(false);
	const fetchAllInFlight = useRef(false);
	const fetchAllDoneIds = useRef(new Set<RepoId>());
	const lastAutoFetchAt = useRef(autoFetch ? Date.now() : 0);
	const windowFocused = useRef(document.hasFocus());
	const windowHidden = useRef(document.visibilityState === "hidden");

	useEffect(() => {
		const unsubscribeProgress = onFetchProgress(({ id, phase, percent }) => {
			setFetchProgress((previous) => ({ ...previous, [id]: { phase, percent } }));
		});
		const unsubscribeDone = onFetchDone(({ id }) => {
			setFetchProgress((previous) => {
				if (previous[id] === undefined) return previous;
				const next = { ...previous };
				delete next[id];
				return next;
			});
			if (fetchAllInFlight.current && !fetchAllDoneIds.current.has(id)) {
				fetchAllDoneIds.current.add(id);
				setFetchAllFinished(fetchAllDoneIds.current.size);
			}
		});
		return () => {
			unsubscribeProgress();
			unsubscribeDone();
		};
	}, []);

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
			lastRefreshAt.current = Date.now();
			setStatuses((previous) => {
				const next: Record<RepoId, RowState> = {};
				for (const repo of list) {
					next[repo.id] = { loading: true, status: previous[repo.id]?.status };
				}
				return next;
			});
			await mapWithConcurrency(list, STATUS_CONCURRENCY, loadStatus);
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

		if (!restoredLastRepo.current) {
			restoredLastRepo.current = true;
			const lastRepoId = readLastRepoId();
			const lastRepo = listed.value.find((repo) => repo.id === lastRepoId);
			if (lastRepo !== undefined) {
				onOpenRepo(lastRepo);
				return;
			}
			if (lastRepoId !== null) writeLastRepoId(null);
		}

		await refreshStatuses(listed.value);
	}, [onOpenRepo, refreshStatuses]);

	useEffect(() => {
		void refreshAll();
	}, [refreshAll]);

	const pollStatuses = useCallback(
		async (immediately: boolean) => {
			const list = reposRef.current;
			if (list === null || pollInFlight.current || fetchAllInFlight.current) return;

			const state = {
				focused: windowFocused.current,
				hidden: windowHidden.current,
				inFlight: false,
				lastRunMs: lastRefreshAt.current,
			};
			if (!(immediately ? shouldRunOnFocus(state) : shouldPoll(state, Date.now()))) return;

			pollInFlight.current = true;
			lastRefreshAt.current = Date.now();
			try {
				await refreshStatuses(list);
			} finally {
				pollInFlight.current = false;
			}
		},
		[refreshStatuses],
	);

	const handleAddRepo = useCallback(async () => {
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
	}, [refreshAll]);

	async function handleRemoveRepo(id: RepoId) {
		setActionError(null);
		const removed = await api.removeRepo(id);
		if (!removed.ok) setActionError(removed.error.message);
		await refreshAll();
	}

	async function handleToggleFavourite(repo: RepoRef) {
		setActionError(null);
		const updated = await api.setFavourite(repo.id, !repo.favourite);
		if (!updated.ok) {
			setActionError(updated.error.message);
			return;
		}

		const replace = (list: RepoRef[] | null) =>
			list === null ? null : list.map((entry) => (entry.id === repo.id ? updated.value : entry));
		reposRef.current = replace(reposRef.current);
		setRepos(replace);
	}

	async function handleOpenRepo(repo: RepoRef, target: OpenTarget) {
		setActionError(null);
		const opened = await api.openRepo(repo.id, target);
		if (!opened.ok) setActionError(opened.error.message);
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

	const handleFetchAll = useCallback(async () => {
		setActionError(null);
		setFetchingAll(true);
		fetchAllInFlight.current = true;
		fetchAllDoneIds.current.clear();
		setFetchProgress({});
		setFetchAllFinished(0);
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
			fetchAllInFlight.current = false;
			fetchAllDoneIds.current.clear();
			setFetchingAll(false);
			setFetchingRows({});
			setFetchProgress({});
			setFetchAllFinished(0);
		}
	}, [refreshStatuses]);

	const runPollTick = useCallback(
		(immediately: boolean) => {
			if (reposRef.current === null) return;

			const nowMs = Date.now();
			const blocked = pollInFlight.current || fetchAllInFlight.current;
			const autoFetchState = {
				focused: windowFocused.current,
				hidden: windowHidden.current,
				inFlight: blocked,
				lastRunMs: lastAutoFetchAt.current,
			};
			if (autoFetch && shouldAutoFetch(autoFetchState, nowMs)) {
				lastAutoFetchAt.current = nowMs;
				void handleFetchAll();
			}
			void pollStatuses(immediately);
		},
		[autoFetch, handleFetchAll, pollStatuses],
	);

	useEffect(() => {
		const onFocus = () => {
			windowFocused.current = true;
			runPollTick(true);
		};
		const onBlur = () => {
			windowFocused.current = false;
		};
		const onVisibilityChange = () => {
			windowHidden.current = document.visibilityState === "hidden";
		};
		const timer = window.setInterval(() => runPollTick(false), POLL_INTERVAL_MS);

		window.addEventListener("focus", onFocus);
		window.addEventListener("blur", onBlur);
		document.addEventListener("visibilitychange", onVisibilityChange);

		return () => {
			window.clearInterval(timer);
			window.removeEventListener("focus", onFocus);
			window.removeEventListener("blur", onBlur);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [runPollTick]);

	useEffect(() => {
		if (menuAction === null) {
			handledMenuAction.current = null;
			return;
		}
		// StrictMode replays effects, so remember the action to never run it twice.
		if (handledMenuAction.current === menuAction) return;
		handledMenuAction.current = menuAction;

		const handlers = {
			"add-repo": handleAddRepo,
			refresh: refreshAll,
			"fetch-all": handleFetchAll,
		};
		void handlers[menuAction]();
		onMenuActionHandled();
	}, [menuAction, handleAddRepo, refreshAll, handleFetchAll, onMenuActionHandled]);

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
			favourite: repo.favourite,
		};
	});
	const sortedRows = sortRepos(rows, sortMode);

	function selectViewMode(mode: ViewMode) {
		setViewMode(mode);
		writeViewMode(mode);
	}

	function selectSortMode(mode: SortMode) {
		setSortMode(mode);
		writeSortMode(mode);
	}

	function selectAutoFetch(enabled: boolean) {
		setAutoFetch(enabled);
		writeAutoFetch(enabled);
		lastAutoFetchAt.current = enabled ? Date.now() : 0;
	}

	return (
		<div className="app-screen">
			<header className="sticky top-(--titlebar-inset) z-(--z-sticky) border-b border-rule bg-paper">
				<div className="mx-auto flex max-w-(--container) flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3">
					<div className="flex items-baseline gap-3">
						<h1>Gitnoculars</h1>
						{repos !== null && (
							<span className="text-sm text-muted tabular-nums">
								{repos.length} {repos.length === 1 ? "repository" : "repositories"}
							</span>
						)}
					</div>

					<div className="ml-auto flex flex-wrap items-center gap-2">
						<label className="flex items-center gap-2 font-display text-sm text-muted">
							Sort
							<select
								value={sortMode}
								onChange={(event) => selectSortMode(event.target.value as SortMode)}
								className={SELECT_FIELD}
							>
								<option value="name">Name</option>
								<option value="attention">Needs attention</option>
							</select>
						</label>
						<div
							role="group"
							aria-label="View"
							className="flex rounded-input border border-rule-2 bg-paper-2 p-0.5"
						>
							{(["list", "grid"] as const).map((mode) => (
								<button
									key={mode}
									type="button"
									aria-pressed={viewMode === mode}
									aria-label={`${mode === "list" ? "List" : "Grid"} view`}
									title={`${mode === "list" ? "List" : "Grid"} view`}
									onClick={() => selectViewMode(mode)}
									className={`inline-flex h-8 w-8 items-center justify-center rounded-[4px] transition-colors duration-(--dur-micro) ${
										viewMode === mode
											? "bg-paper text-accent shadow-(--shadow-card)"
											: "text-muted hover:text-ink"
									}`}
								>
									<Icon name={mode} />
								</button>
							))}
						</div>
						<label className="flex items-center gap-2 font-display text-sm text-muted">
							<input
								type="checkbox"
								checked={autoFetch}
								onChange={(event) => selectAutoFetch(event.target.checked)}
								className="size-4 accent-accent"
							/>
							Auto-fetch ({AUTO_FETCH_INTERVAL_MS / 60_000} min)
						</label>
						<button
							type="button"
							className={SECONDARY_BUTTON}
							onClick={() => void refreshAll()}
							disabled={initialLoading}
						>
							<Icon name="refresh" />
							Refresh
						</button>
						{fetchingAll && (
							<span role="status" className="text-sm text-muted tabular-nums">
								{fetchAllFinished} of {repos?.length ?? 0} fetched
							</span>
						)}
						<button
							type="button"
							className={SECONDARY_BUTTON}
							onClick={() => void handleFetchAll()}
							disabled={fetchingAll || repos === null}
						>
							{fetchingAll ? (
								<Spinner label="Fetching all repositories" />
							) : (
								<Icon name="download" />
							)}
							{fetchingAll ? "Fetching…" : "Fetch all"}
						</button>
						<button
							type="button"
							className={PRIMARY_BUTTON}
							onClick={() => void handleAddRepo()}
							disabled={adding}
						>
							{adding ? <Spinner label="Adding repository" /> : <Icon name="plus" />}
							Add repo
						</button>
					</div>
				</div>
			</header>

			<main className="mx-auto max-w-(--container) px-6 py-5">
				{(listError !== null || actionError !== null || fetchSummary !== null) && (
					<div className="mb-4 space-y-2">
						{listError !== null && (
							<div role="alert" className={`flex flex-wrap items-center gap-3 ${NOTICE_ERROR}`}>
								<p className="min-w-0 flex-1 break-words">{listError}</p>
								<button type="button" className={SMALL_BUTTON} onClick={() => void refreshAll()}>
									Retry
								</button>
							</div>
						)}
						{actionError !== null && (
							<div role="alert" className={NOTICE_ERROR}>
								{actionError}
							</div>
						)}
						{fetchSummary !== null && (
							<div role="status" className={NOTICE_WARNING}>
								{fetchSummary}
							</div>
						)}
					</div>
				)}

				{repos === null && initialLoading && (
					<div className="flex items-center gap-2 py-8 text-sm text-muted">
						<Spinner label="Loading repositories" />
						Loading repositories…
					</div>
				)}

				{repos !== null && repos.length === 0 && (
					<div className="rounded-card border border-rule px-6 py-12">
						<h2>No repositories yet</h2>
						<p className="mt-1 text-sm text-muted">
							Add a folder inside a git work tree to watch its branch, changes, and sync state.
						</p>
						<button
							type="button"
							className={`${PRIMARY_BUTTON} mt-5`}
							onClick={() => void handleAddRepo()}
							disabled={adding}
						>
							{adding ? <Spinner label="Adding repository" /> : <Icon name="plus" />}
							Add repo
						</button>
					</div>
				)}

				{repos !== null && repos.length > 0 && viewMode === "list" && (
					<div className="overflow-x-auto">
						<table className="w-full min-w-[56rem] table-fixed border-collapse text-left">
							<colgroup>
								<col className="w-[32%]" />
								<col className="w-[18%]" />
								<col className="w-[14%]" />
								<col className="w-[18%]" />
								<col className="w-[18%]" />
							</colgroup>
							<thead>
								<tr className="border-b border-rule-2 font-display text-xs text-muted">
									<th scope="col" className="px-3 py-2 font-medium">
										Repository
									</th>
									<th scope="col" className="px-3 py-2 font-medium">
										Branch
									</th>
									<th scope="col" className="px-3 py-2 font-medium">
										Changes
									</th>
									<th scope="col" className="px-3 py-2 font-medium">
										Sync
									</th>
									<th scope="col" className="px-3 py-2 text-right font-medium">
										Actions
									</th>
								</tr>
							</thead>
							<tbody>
								{sortedRows.map(({ repo, state, fetchError }) => {
									const status = state.status;
									const errorMessage = fetchError?.message ?? state.error?.message;
									const isFetching = fetchingRows[repo.id] === true;
									const progress = fetchProgress[repo.id];

									return (
										<tr
											key={repo.id}
											onClick={() => onOpenRepo(repo)}
											className="cursor-pointer border-b border-rule align-top transition-colors duration-(--dur-micro) hover:bg-paper-2"
										>
											<td className="min-w-0 px-3 py-3">
												<div className="flex min-w-0 items-center gap-1.5">
													<FavouriteButton
														repo={repo}
														onToggle={() => void handleToggleFavourite(repo)}
													/>
													<button
														type="button"
														onClick={(event) => {
															event.stopPropagation();
															onOpenRepo(repo);
														}}
														className="block min-w-0 truncate rounded-input text-left font-display text-base font-semibold hover:text-accent"
													>
														{repo.name}
													</button>
												</div>
												<div className="mt-0.5 flex min-w-0 items-center gap-1">
													<p
														className="min-w-0 flex-1 truncate font-outlier text-xs text-muted"
														title={repo.path}
													>
														{repo.path}
													</p>
													<OpenButtons
														repo={repo}
														onOpen={(target) => void handleOpenRepo(repo, target)}
													/>
												</div>
												{errorMessage !== undefined && (
													<p className="mt-1 text-xs break-words text-error">{errorMessage}</p>
												)}
											</td>

											<td className="px-3 py-3">
												<div className="flex min-w-0 flex-wrap items-center gap-x-2">
													<span
														className="truncate font-outlier text-sm"
														title={status?.branch ?? undefined}
													>
														{status === undefined ? "—" : branchLabel(status)}
													</span>
													{status?.detached === true && <Badge tone="warning">detached</Badge>}
												</div>
											</td>

											<td className="px-3 py-3">
												{status === undefined ? (
													<span className="text-sm text-muted">—</span>
												) : (
													<Badge tone={changeTone(status)} title={changeBreakdown(status.changes)}>
														{changeSummaryLabel(status.changes)}
													</Badge>
												)}
											</td>

											<td className="px-3 py-3">
												{status === undefined ? (
													<span className="text-sm text-muted">—</span>
												) : (
													<>
														<Badge
															tone={syncTone(status)}
															title={status.upstream ?? "No upstream branch"}
														>
															{aheadBehindLabel(status)}
														</Badge>
														<p className="text-xs text-muted">
															Fetched {relativeTime(status.lastFetch)}
														</p>
													</>
												)}
											</td>

											<td className="px-3 py-2.5">
												<RowActions
													repo={repo}
													loading={state.loading}
													fetching={isFetching}
													progress={progress}
													onFetch={() => void handleFetchRepo(repo)}
													onRemove={() => void handleRemoveRepo(repo.id)}
												/>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				)}

				{repos !== null && repos.length > 0 && viewMode === "grid" && (
					<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
						{sortedRows.map(({ repo, state, fetchError }) => {
							const status = state.status;
							const errorMessage = fetchError?.message ?? state.error?.message;
							const progress = fetchProgress[repo.id];

							return (
								<li
									key={repo.id}
									onClick={() => onOpenRepo(repo)}
									className="flex min-w-0 cursor-pointer flex-col gap-3 rounded-card border border-rule bg-paper p-4 shadow-(--shadow-card) transition-[background-color,border-color] duration-(--dur-micro) hover:border-rule-2 hover:bg-paper-2"
								>
									<div className="min-w-0">
										<div className="flex min-w-0 items-center gap-1.5">
											<FavouriteButton
												repo={repo}
												onToggle={() => void handleToggleFavourite(repo)}
											/>
											<button
												type="button"
												onClick={(event) => {
													event.stopPropagation();
													onOpenRepo(repo);
												}}
												className="block min-w-0 truncate rounded-input text-left font-display text-base font-semibold hover:text-accent"
											>
												{repo.name}
											</button>
										</div>
										<div className="mt-0.5 flex min-w-0 items-center gap-1">
											<p
												className="flex min-w-0 flex-1 items-center gap-1.5 truncate font-outlier text-xs text-muted"
												title={repo.path}
											>
												<Icon name="folder" className="size-3.5" />
												<span className="truncate">{repo.path}</span>
											</p>
											<OpenButtons
												repo={repo}
												onOpen={(target) => void handleOpenRepo(repo, target)}
											/>
										</div>
									</div>

									<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
										<Icon name="branch" className="size-3.5 text-muted" />
										<span
											className="truncate font-outlier text-sm"
											title={status?.branch ?? undefined}
										>
											{status === undefined ? "—" : branchLabel(status)}
										</span>
										{status?.detached === true && <Badge tone="warning">detached</Badge>}
									</div>

									<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-rule pt-3">
										{status === undefined ? (
											<span className="text-sm text-muted">—</span>
										) : (
											<>
												<Badge tone={changeTone(status)} title={changeBreakdown(status.changes)}>
													{changeSummaryLabel(status.changes)}
												</Badge>
												<Badge
													tone={syncTone(status)}
													title={status.upstream ?? "No upstream branch"}
												>
													{aheadBehindLabel(status)}
												</Badge>
											</>
										)}
									</div>

									{status !== undefined && (
										<p className="text-xs text-muted">Fetched {relativeTime(status.lastFetch)}</p>
									)}
									{errorMessage !== undefined && (
										<p className="text-xs break-words text-error">{errorMessage}</p>
									)}

									<div className="mt-auto">
										<RowActions
											repo={repo}
											loading={state.loading}
											fetching={fetchingRows[repo.id] === true}
											progress={progress}
											onFetch={() => void handleFetchRepo(repo)}
											onRemove={() => void handleRemoveRepo(repo.id)}
										/>
									</div>
								</li>
							);
						})}
					</ul>
				)}
			</main>
		</div>
	);
}
