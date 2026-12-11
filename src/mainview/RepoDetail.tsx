import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { trackedChangeCount } from "../shared/changes";
import type {
	BranchEntry,
	ChangedFile,
	CommitNode,
	DiffMode,
	RepoRef,
	RepoStatus,
	SubmoduleEntry,
} from "../shared/types";
import { api } from "./api";
import { CommitGraph } from "./CommitGraph";
import { DiffView, type DiffState } from "./DiffView";
import {
	aheadBehindLabel,
	branchLabel,
	filePathLabel,
	fileStatusLetter,
	relativeTime,
} from "./format";
import { Icon } from "./Icon";
import { RemoveButton } from "./RemoveButton";
import { Badge, Spinner } from "./StatusBadge";
import {
	NOTICE_ERROR,
	PRIMARY_BUTTON,
	SECONDARY_BUTTON,
	SELECT_FIELD,
	SMALL_BUTTON,
	syncTone,
} from "./ui";

const DIFF_TABS: { mode: DiffMode; label: string }[] = [
	{ mode: "working", label: "Working" },
	{ mode: "staged", label: "Staged" },
	{ mode: "incoming", label: "Incoming" },
	{ mode: "outgoing", label: "Outgoing" },
];

const FILE_LETTER_CLASSES: Record<ChangedFile["kind"], string> = {
	tracked: "text-warning",
	untracked: "text-success",
	conflicted: "text-error",
};

const COMMIT_SCOPES: { all: boolean; label: string }[] = [
	{ all: true, label: "All branches" },
	{ all: false, label: "Current branch" },
];

export function RepoDetail({
	repo,
	onBack,
	onOpenRepo,
}: {
	repo: RepoRef;
	onBack: () => void;
	onOpenRepo: (repo: RepoRef) => void;
}) {
	const [status, setStatus] = useState<RepoStatus | null>(null);
	const [statusLoading, setStatusLoading] = useState(true);
	const [statusError, setStatusError] = useState<string | null>(null);
	const [branches, setBranches] = useState<BranchEntry[] | null>(null);
	const [branchesError, setBranchesError] = useState<string | null>(null);
	const [submodules, setSubmodules] = useState<SubmoduleEntry[] | null>(null);
	const [submodulesLoading, setSubmodulesLoading] = useState(true);
	const [submodulesError, setSubmodulesError] = useState<string | null>(null);
	const [opening, setOpening] = useState<string | null>(null);
	const [commits, setCommits] = useState<CommitNode[]>([]);
	const [commitsLoading, setCommitsLoading] = useState(true);
	const [commitsError, setCommitsError] = useState<string | null>(null);
	const [hasMoreCommits, setHasMoreCommits] = useState(false);
	const [loadingMoreCommits, setLoadingMoreCommits] = useState(false);
	const [allBranches, setAllBranches] = useState(true);
	const [selectedCommit, setSelectedCommit] = useState<CommitNode | null>(null);
	const [commitDiff, setCommitDiff] = useState<DiffState | undefined>(undefined);
	const [switching, setSwitching] = useState(false);
	const [switchError, setSwitchError] = useState<string | null>(null);
	const [fetching, setFetching] = useState(false);
	const [actionError, setActionError] = useState<string | null>(null);
	const [diffMode, setDiffMode] = useState<DiffMode>("working");
	const [diffs, setDiffs] = useState<Partial<Record<DiffMode, DiffState>>>({});
	const [untrackedDiff, setUntrackedDiff] = useState<{ path: string; state: DiffState } | null>(
		null,
	);
	const [favourite, setFavourite] = useState(repo.favourite);

	const statusToken = useRef(0);
	const branchToken = useRef(0);
	const submoduleToken = useRef(0);
	const commitToken = useRef(0);
	const commitDiffToken = useRef(0);
	const diffTokens = useRef(new Map<DiffMode, number>());
	const untrackedToken = useRef(0);

	const refreshStatus = useCallback(async () => {
		const token = statusToken.current + 1;
		statusToken.current = token;
		setStatusLoading(true);

		const result = await api.getStatus(repo.id);
		if (statusToken.current !== token) return;

		setStatusLoading(false);
		if (result.ok) {
			setStatus(result.value);
			setStatusError(null);
		} else {
			setStatusError(result.error.message);
		}
	}, [repo.id]);

	const refreshBranches = useCallback(async () => {
		const token = branchToken.current + 1;
		branchToken.current = token;

		const result = await api.listBranches(repo.id);
		if (branchToken.current !== token) return;

		if (result.ok) {
			setBranches(result.value);
			setBranchesError(null);
		} else {
			setBranchesError(result.error.message);
		}
	}, [repo.id]);

	const refreshSubmodules = useCallback(async () => {
		const token = submoduleToken.current + 1;
		submoduleToken.current = token;
		setSubmodulesLoading(true);

		const result = await api.getSubmodules(repo.id);
		if (submoduleToken.current !== token) return;

		setSubmodulesLoading(false);
		if (result.ok) {
			setSubmodules(result.value);
			setSubmodulesError(null);
		} else {
			setSubmodulesError(result.error.message);
		}
	}, [repo.id]);

	const refreshCommits = useCallback(async () => {
		const token = commitToken.current + 1;
		commitToken.current = token;
		setCommitsLoading(true);

		const result = await api.getCommitGraph(repo.id, 0, allBranches);
		if (commitToken.current !== token) return;

		setCommitsLoading(false);
		if (result.ok) {
			setCommits(result.value.commits);
			setHasMoreCommits(result.value.hasMore);
			setCommitsError(null);
		} else {
			setCommitsError(result.error.message);
		}
	}, [repo.id, allBranches]);

	const resetCommits = useCallback(() => {
		commitToken.current += 1;
		commitDiffToken.current += 1;
		setCommits([]);
		setHasMoreCommits(false);
		setLoadingMoreCommits(false);
		setCommitsError(null);
		setSelectedCommit(null);
		setCommitDiff(undefined);
	}, []);

	const loadMoreCommits = useCallback(async () => {
		if (loadingMoreCommits || commitsLoading || !hasMoreCommits) return;

		const token = commitToken.current;
		setLoadingMoreCommits(true);
		const result = await api.getCommitGraph(repo.id, commits.length, allBranches);
		setLoadingMoreCommits(false);
		if (commitToken.current !== token) return;

		if (!result.ok) {
			setCommitsError(result.error.message);
			return;
		}

		setCommitsError(null);
		setCommits((previous) => [...previous, ...result.value.commits]);
		setHasMoreCommits(result.value.hasMore);
	}, [commits.length, allBranches, loadingMoreCommits, commitsLoading, hasMoreCommits, repo.id]);

	const selectCommit = useCallback(
		async (commit: CommitNode) => {
			const token = commitDiffToken.current + 1;
			commitDiffToken.current = token;
			untrackedToken.current += 1;
			setUntrackedDiff(null);
			setSelectedCommit(commit);
			setCommitDiff({ loading: true });

			const result = await api.getCommitDiff(repo.id, commit.hash);
			if (commitDiffToken.current !== token) return;

			setCommitDiff(
				result.ok
					? { loading: false, result: result.value }
					: { loading: false, error: result.error.message },
			);
		},
		[repo.id],
	);

	const loadDiff = useCallback(
		async (mode: DiffMode) => {
			const token = (diffTokens.current.get(mode) ?? 0) + 1;
			diffTokens.current.set(mode, token);
			setDiffs((previous) => ({ ...previous, [mode]: { loading: true } }));

			const result = await api.getDiff(repo.id, mode);
			if (diffTokens.current.get(mode) !== token) return;

			setDiffs((previous) => ({
				...previous,
				[mode]: result.ok
					? { loading: false, result: result.value }
					: { loading: false, error: result.error.message },
			}));
		},
		[repo.id],
	);

	const loadUntrackedDiff = useCallback(
		async (path: string) => {
			const token = untrackedToken.current + 1;
			untrackedToken.current = token;
			setUntrackedDiff({ path, state: { loading: true } });

			const result = await api.getUntrackedDiff(repo.id, path);
			if (untrackedToken.current !== token) return;

			setUntrackedDiff({
				path,
				state: result.ok
					? { loading: false, result: result.value }
					: { loading: false, error: result.error.message },
			});
		},
		[repo.id],
	);

	const resetDiffs = useCallback(() => {
		diffTokens.current.clear();
		untrackedToken.current += 1;
		setDiffs({});
		setUntrackedDiff(null);
	}, []);

	const reload = useCallback(async () => {
		resetDiffs();
		resetCommits();
		await Promise.all([refreshStatus(), refreshBranches(), refreshSubmodules(), refreshCommits()]);
		void loadDiff(diffMode);
	}, [
		resetDiffs,
		resetCommits,
		refreshStatus,
		refreshBranches,
		refreshSubmodules,
		refreshCommits,
		loadDiff,
		diffMode,
	]);

	useEffect(() => {
		resetCommits();
		void refreshCommits();
	}, [resetCommits, refreshCommits]);

	useEffect(() => {
		void refreshStatus();
		void refreshBranches();
		void refreshSubmodules();
		void loadDiff("working");
	}, [refreshStatus, refreshBranches, refreshSubmodules, loadDiff]);

	useEffect(() => {
		const onFocus = () => void reload();
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [reload]);

	const currentLocalBranch =
		branches?.find((branch) => branch.current && branch.kind === "local")?.name ?? "";
	const trackedChanges = status === null ? 0 : trackedChangeCount(status.changes);
	const branchLocked = trackedChanges > 0;
	const branchPickerDisabled =
		switching || branchLocked || branches === null || statusLoading || status === null;

	async function handleSwitchBranch(event: ChangeEvent<HTMLSelectElement>) {
		const branch = event.target.value;
		if (branch === "" || branch === currentLocalBranch) return;

		setSwitching(true);
		setSwitchError(null);
		const result = await api.switchBranch(repo.id, branch);
		setSwitching(false);

		if (!result.ok) {
			setSwitchError(result.error.message);
			return;
		}

		await reload();
	}

	async function handleFetch() {
		setFetching(true);
		setActionError(null);
		const result = await api.fetchRepo(repo.id);
		setFetching(false);

		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}

		await reload();
	}

	async function handleOpenCommit(hash: string) {
		setActionError(null);
		const result = await api.openCommit(repo.id, hash);
		if (!result.ok) setActionError(result.error.message);
	}

	async function handleOpenRemote() {
		setActionError(null);
		const result = await api.openRemote(repo.id);
		if (!result.ok) setActionError(result.error.message);
	}

	async function handleToggleFavourite() {
		setActionError(null);
		const result = await api.setFavourite(repo.id, !favourite);
		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}
		setFavourite(result.value.favourite);
	}

	async function handleOpenInEditor() {
		setActionError(null);
		const result = await api.openRepo(repo.id, "editor");
		if (!result.ok) setActionError(result.error.message);
	}

	async function handleReveal() {
		setActionError(null);
		const result = await api.openRepo(repo.id, "fileManager");
		if (!result.ok) setActionError(result.error.message);
	}

	async function handleRemove() {
		setActionError(null);
		const result = await api.removeRepo(repo.id);
		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}
		onBack();
	}

	async function handleOpenSubmodule(entry: SubmoduleEntry) {
		if (opening !== null) return;

		setOpening(entry.path);
		setActionError(null);
		try {
			const added = await api.addRepo(entry.absolutePath);
			if (added.ok) {
				onOpenRepo(added.value);
				return;
			}

			if (added.error.code !== "duplicate") {
				setActionError(added.error.message);
				return;
			}

			const listed = await api.listRepos();
			if (!listed.ok) {
				setActionError(listed.error.message);
				return;
			}

			const existing = listed.value.find(
				(item) => item.path.toLowerCase() === entry.absolutePath.toLowerCase(),
			);
			if (existing === undefined) {
				setActionError(added.error.message);
				return;
			}

			onOpenRepo(existing);
		} finally {
			setOpening(null);
		}
	}

	function selectDiffMode(mode: DiffMode) {
		untrackedToken.current += 1;
		setUntrackedDiff(null);
		commitDiffToken.current += 1;
		setSelectedCommit(null);
		setCommitDiff(undefined);
		setDiffMode(mode);
		if (diffs[mode] === undefined) void loadDiff(mode);
	}

	const files = status?.files ?? [];
	const showSubmodules = submodulesError !== null || (submodules !== null && submodules.length > 0);

	return (
		<div className="app-screen">
			<header className="sticky top-(--titlebar-inset) z-(--z-sticky) border-b border-rule bg-paper">
				<div className="mx-auto max-w-(--container) px-6 py-3">
					<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
						<button type="button" className={SECONDARY_BUTTON} onClick={onBack}>
							<Icon name="back" />
							Back
						</button>
						<div className="min-w-0 flex-1">
							<div className="flex min-w-0 items-center gap-1.5">
								<h1 className="truncate">{repo.name}</h1>
								<button
									type="button"
									aria-pressed={favourite}
									aria-label={favourite ? `Unpin ${repo.name}` : `Pin ${repo.name} to the top`}
									title={favourite ? `Unpin ${repo.name}` : `Pin ${repo.name} to the top`}
									className={`inline-flex size-7 shrink-0 items-center justify-center rounded-input transition-colors duration-(--dur-micro) hover:bg-paper-2 ${
										favourite ? "text-warning" : "text-muted hover:text-ink"
									}`}
									onClick={() => void handleToggleFavourite()}
								>
									<Icon name="star" filled={favourite} className="size-4" />
								</button>
							</div>
							<p className="truncate font-outlier text-xs text-muted" title={repo.path}>
								{repo.path}
							</p>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<RemoveButton name={repo.name} onConfirm={() => void handleRemove()} />
							<button
								type="button"
								className={SECONDARY_BUTTON}
								onClick={() => void handleOpenInEditor()}
							>
								<Icon name="editor" />
								Open in editor
							</button>
							<button
								type="button"
								className={SECONDARY_BUTTON}
								onClick={() => void handleReveal()}
							>
								<Icon name="reveal" />
								Reveal
							</button>
							<button
								type="button"
								className={SECONDARY_BUTTON}
								onClick={() => void handleOpenRemote()}
							>
								<Icon name="external" />
								Open remote
							</button>
							<button type="button" className={SECONDARY_BUTTON} onClick={() => void reload()}>
								<Icon name="refresh" />
								Refresh
							</button>
							<button
								type="button"
								className={PRIMARY_BUTTON}
								onClick={() => void handleFetch()}
								disabled={fetching}
							>
								{fetching ? <Spinner label={`Fetching ${repo.name}`} /> : <Icon name="download" />}
								{fetching ? "Fetching…" : "Fetch"}
							</button>
						</div>
					</div>

					<div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2 border-t border-rule pt-3">
						<div className="min-w-0 sm:w-80">
							<label htmlFor="branch-picker" className="mb-1 block font-display text-xs text-muted">
								Branch
							</label>
							<select
								id="branch-picker"
								value={currentLocalBranch}
								disabled={branchPickerDisabled}
								onChange={(event) => void handleSwitchBranch(event)}
								className={`${SELECT_FIELD} w-full font-outlier`}
							>
								<option value="" disabled>
									{branches === null
										? "Loading branches…"
										: status?.detached === true
											? "Detached HEAD"
											: "Select a branch"}
								</option>
								{branches?.some((branch) => branch.kind === "local") === true && (
									<optgroup label="Local branches">
										{branches
											.filter((branch) => branch.kind === "local")
											.map((branch) => (
												<option key={branch.name} value={branch.name}>
													{branch.name}
												</option>
											))}
									</optgroup>
								)}
								{branches?.some((branch) => branch.kind === "remote") === true && (
									<optgroup label="Remote branches">
										{branches
											.filter((branch) => branch.kind === "remote")
											.map((branch) => (
												<option key={branch.name} value={branch.name}>
													{branch.name}
												</option>
											))}
									</optgroup>
								)}
							</select>
							{branchLocked && (
								<p className="mt-1 text-xs text-warning">
									Commit or stash tracked changes to switch branches.
								</p>
							)}
							{switching && (
								<p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
									<Spinner label="Switching branch" />
									Switching…
								</p>
							)}
							{switchError !== null && (
								<p role="alert" className="mt-1 text-xs break-words text-error">
									{switchError}
								</p>
							)}
							{branchesError !== null && (
								<p role="alert" className="mt-1 text-xs break-words text-error">
									{branchesError}
								</p>
							)}
						</div>

						<div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-2">
							{status === null ? (
								<span className="text-sm text-muted">—</span>
							) : (
								<>
									<span className="text-sm text-muted">On</span>
									<span className="font-outlier text-sm font-medium">{branchLabel(status)}</span>
									{status.detached && <Badge tone="warning">detached</Badge>}
									<Badge tone={syncTone(status)}>{aheadBehindLabel(status)}</Badge>
									<span className="text-sm text-muted">
										Fetched {relativeTime(status.lastFetch)}
									</span>
								</>
							)}
							{statusLoading && <Spinner label="Loading repository status" />}
						</div>
					</div>
				</div>
			</header>

			<main className="mx-auto max-w-(--container) px-6 py-5">
				{actionError !== null && (
					<div role="alert" className={`mb-4 ${NOTICE_ERROR}`}>
						{actionError}
					</div>
				)}

				<div className="grid gap-6 lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]">
					<div className="min-w-0 space-y-6 self-start">
						<section className="min-w-0">
							<div className="mb-2 flex items-baseline justify-between border-b border-rule-2 pb-2">
								<h2>Changed files</h2>
								<span className="text-sm text-muted tabular-nums">
									{statusLoading && status === null ? "" : files.length}
								</span>
							</div>

							{statusError !== null ? (
								<p role="alert" className={NOTICE_ERROR}>
									{statusError}
								</p>
							) : statusLoading && status === null ? (
								<div className="flex items-center gap-2 py-2 text-sm text-muted">
									<Spinner label="Loading changed files" />
									Loading…
								</div>
							) : files.length === 0 ? (
								<p className="py-6 text-sm text-muted">No changes</p>
							) : (
								<ul>
									{files.map((file) => (
										<li
											key={`${file.origPath ?? ""}:${file.path}`}
											className="flex items-start gap-3 border-b border-rule px-1 py-2"
										>
											<span
												aria-hidden="true"
												className={`w-4 shrink-0 text-center font-outlier text-xs font-semibold ${FILE_LETTER_CLASSES[file.kind]}`}
											>
												{fileStatusLetter(file)}
											</span>
											{file.kind === "untracked" ? (
												<button
													type="button"
													aria-label={`View diff for ${filePathLabel(file)}`}
													aria-pressed={untrackedDiff?.path === file.path}
													title={filePathLabel(file)}
													onClick={() => {
														commitDiffToken.current += 1;
														setSelectedCommit(null);
														setCommitDiff(undefined);
														setDiffMode("working");
														void loadUntrackedDiff(file.path);
													}}
													className={`min-w-0 rounded-input text-left font-outlier text-xs break-all underline decoration-dotted decoration-rule-2 underline-offset-2 transition-colors duration-(--dur-micro) hover:text-accent hover:decoration-accent ${
														untrackedDiff?.path === file.path ? "text-accent" : "text-ink-2"
													}`}
												>
													{filePathLabel(file)}
												</button>
											) : (
												<span
													className="min-w-0 font-outlier text-xs break-all text-ink-2"
													title={filePathLabel(file)}
												>
													{filePathLabel(file)}
												</span>
											)}
										</li>
									))}
								</ul>
							)}
						</section>

						{showSubmodules && (
							<section aria-labelledby="submodules-heading" className="min-w-0">
								<div className="mb-2 flex items-baseline justify-between border-b border-rule-2 pb-2">
									<h2 id="submodules-heading">Submodules</h2>
									<div className="flex items-center gap-2">
										{submodulesLoading && <Spinner label="Loading submodules" />}
										<span className="text-sm text-muted tabular-nums">
											{submodules?.length ?? 0}
										</span>
									</div>
								</div>

								{submodulesError !== null ? (
									<p role="alert" className={NOTICE_ERROR}>
										{submodulesError}
									</p>
								) : (
									<ul>
										{submodules?.map((entry) => (
											<li
												key={entry.path}
												className="flex items-start gap-3 border-b border-rule px-1 py-2"
											>
												<div className="min-w-0 flex-1">
													<p
														className="font-outlier text-xs break-all text-ink-2"
														title={entry.path}
													>
														{entry.path}
													</p>
													<div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
														<span className="font-outlier text-xs text-muted" title={entry.commit}>
															{entry.commit.slice(0, 7)}
														</span>
														{!entry.initialized && <Badge tone="warning">not initialised</Badge>}
														{entry.outOfSync && <Badge tone="warning">out of sync</Badge>}
														{entry.modified && <Badge tone="danger">modified</Badge>}
														{entry.untracked && <Badge tone="neutral">untracked</Badge>}
													</div>
												</div>
												<button
													type="button"
													className={SMALL_BUTTON}
													aria-label={`Open submodule ${entry.path}`}
													disabled={opening !== null}
													onClick={() => void handleOpenSubmodule(entry)}
												>
													{opening === entry.path ? (
														<Spinner label={`Opening submodule ${entry.path}`} />
													) : (
														<Icon name="folder" />
													)}
													Open
												</button>
											</li>
										))}
									</ul>
								)}
							</section>
						)}

						<section aria-labelledby="commits-heading">
							<div className="mb-2 border-b border-rule-2 pb-2">
								<div className="flex items-baseline justify-between gap-3">
									<h2 id="commits-heading">Commits</h2>
									<div className="flex items-center gap-2">
										{commitsLoading && <Spinner label="Loading commit graph" />}
										{commits.length > 0 && (
											<span className="text-sm text-muted tabular-nums">
												{commits.length}
												{hasMoreCommits ? "+" : ""}
											</span>
										)}
									</div>
								</div>
								<div
									role="group"
									aria-label="Commit scope"
									className="mt-2 inline-flex rounded-input border border-rule-2 bg-paper-2 p-0.5"
								>
									{COMMIT_SCOPES.map((scope) => {
										const active = scope.all === allBranches;
										return (
											<button
												key={scope.label}
												type="button"
												aria-pressed={active}
												onClick={() => setAllBranches(scope.all)}
												className={`h-6 rounded-input px-2 font-display text-xs font-medium transition-colors duration-(--dur-micro) ${
													active
														? "bg-paper text-ink shadow-(--shadow-card)"
														: "text-muted hover:text-ink"
												}`}
											>
												{scope.label}
											</button>
										);
									})}
								</div>
							</div>

							{commitsError !== null && (
								<p role="alert" className={`mb-3 ${NOTICE_ERROR}`}>
									{commitsError}
								</p>
							)}

							{commits.length === 0 ? (
								commitsLoading ? (
									<div className="flex items-center gap-2 py-3 text-sm text-muted">
										<Spinner label="Loading commit graph" />
										Loading commits…
									</div>
								) : (
									<p className="py-4 text-sm text-muted">No commits to show.</p>
								)
							) : (
								<>
									<CommitGraph
										commits={commits}
										selectedHash={selectedCommit?.hash ?? null}
										onSelect={(commit) => void selectCommit(commit)}
									/>
									{hasMoreCommits && (
										<div className="mt-3">
											<button
												type="button"
												className={SMALL_BUTTON}
												disabled={loadingMoreCommits || commitsLoading}
												onClick={() => void loadMoreCommits()}
											>
												{loadingMoreCommits && <Spinner label="Loading more commits" />}
												{loadingMoreCommits ? "Loading…" : "Load more commits"}
											</button>
										</div>
									)}
								</>
							)}
						</section>
					</div>

					<section className="min-w-0" aria-label="Diff">
						<div
							role="group"
							aria-label="Diff mode"
							className="mb-3 flex flex-wrap gap-1 border-b border-rule-2"
						>
							{DIFF_TABS.map((tab) => {
								const active = selectedCommit === null && tab.mode === diffMode;
								return (
									<button
										key={tab.mode}
										type="button"
										aria-pressed={active}
										onClick={() => selectDiffMode(tab.mode)}
										className={`-mb-px h-9 border-b-2 px-3 font-display text-sm font-medium transition-colors duration-(--dur-micro) ${
											active
												? "border-accent text-ink"
												: "border-transparent text-muted hover:text-ink"
										}`}
									>
										{tab.label}
									</button>
								);
							})}
						</div>

						{selectedCommit !== null && (
							<div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-input border border-rule-2 bg-paper-2 px-3 py-2">
								<div className="min-w-0 flex-1">
									<p className="flex min-w-0 items-baseline gap-2">
										<span className="shrink-0 font-outlier text-xs text-muted">
											{selectedCommit.shortHash}
										</span>
										<span className="min-w-0 truncate text-sm text-ink-2">
											{selectedCommit.subject}
										</span>
									</p>
									<p className="truncate text-xs text-muted">
										{selectedCommit.author} · {relativeTime(selectedCommit.committedAt)}
									</p>
								</div>
								<button
									type="button"
									className={SMALL_BUTTON}
									aria-label={`Open commit ${selectedCommit.shortHash} in your browser`}
									onClick={() => void handleOpenCommit(selectedCommit.hash)}
								>
									<Icon name="external" />
									Open on web
								</button>
							</div>
						)}

						<div className="min-w-0 overflow-x-auto">
							<DiffView
								state={
									selectedCommit !== null
										? commitDiff
										: untrackedDiff !== null
											? untrackedDiff.state
											: diffs[diffMode]
								}
							/>
						</div>
					</section>
				</div>
			</main>
		</div>
	);
}
