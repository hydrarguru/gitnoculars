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
import { ActionButton } from "./ActionButton";
import { api } from "./api";
import { CommitGraph } from "./CommitGraph";
import { ConfirmButton } from "./ConfirmButton";
import { ConfirmDialog } from "./ConfirmDialog";
import { DiffView, type DiffState } from "./DiffView";
import {
	aheadBehindLabel,
	branchLabel,
	filePathLabel,
	fileStatusLetter,
	relativeTime,
} from "./format";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { RemoveButton } from "./RemoveButton";
import { SettingsButton } from "./settings";
import { Badge, Spinner } from "./StatusBadge";
import {
	NOTICE_ERROR,
	PRIMARY_BUTTON,
	SECONDARY_BUTTON,
	SELECT_FIELD,
	SMALL_BUTTON,
	syncTone,
} from "./ui";

type ViewTab = "changes" | "history" | "submodules";

const DIFF_TABS: { mode: DiffMode; label: string; tab: ViewTab }[] = [
	{ mode: "working", label: "Working", tab: "changes" },
	{ mode: "staged", label: "Staged", tab: "changes" },
	{ mode: "incoming", label: "Incoming", tab: "history" },
	{ mode: "outgoing", label: "Outgoing", tab: "history" },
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

const COMMIT_MESSAGE_MAX_LENGTH = 5000;

const STASH_TITLE = "Moves tracked changes into git stash; untracked files stay";

const SUBMODULE_DIRTY_TITLE = "Commit or stash changes inside the submodules first";

function fileHasStagedChanges(file: ChangedFile): boolean {
	return file.kind === "tracked" && file.indexStatus !== ".";
}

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
	const [actionStatus, setActionStatus] = useState<string | null>(null);
	const [busyPath, setBusyPath] = useState<string | null>(null);
	const [commitMessage, setCommitMessage] = useState("");
	const [committing, setCommitting] = useState(false);
	const [pulling, setPulling] = useState(false);
	const [pullDialogOpen, setPullDialogOpen] = useState(false);
	const [stagingAll, setStagingAll] = useState(false);
	const [pushing, setPushing] = useState(false);
	const [stashing, setStashing] = useState(false);
	const [updatingSubmodules, setUpdatingSubmodules] = useState(false);
	const [tab, setTab] = useState<ViewTab>("changes");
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
	const stagedCount = status?.changes.staged ?? 0;
	const upstream = status?.upstream ?? null;
	const detached = status?.detached ?? false;
	const behind = status?.behind ?? 0;
	const branchLocked = trackedChanges > 0;
	const branchPickerDisabled =
		switching || branchLocked || branches === null || statusLoading || status === null;

	const trimmedCommitMessage = commitMessage.trim();
	const commitRefusal =
		committing === true
			? "A commit is already running."
			: stagedCount === 0
				? "Stage a change first."
				: trimmedCommitMessage === ""
					? "Enter a commit message."
					: null;

	const pullTarget = upstream ?? "upstream";
	const pullConfirmLabel =
		behind > 0 ? `Pull ${behind} commits from ${pullTarget}` : `Pull from ${pullTarget}`;
	const pullRefusal =
		detached === true
			? "Detached HEAD cannot pull."
			: upstream === null
				? "This branch has no upstream to pull from."
				: trackedChanges > 0
					? "Commit or stash tracked changes before pulling."
					: pulling
						? "A pull is already running."
						: null;

	const pushRefusal =
		detached === true
			? "Detached HEAD cannot push."
			: upstream === null
				? "This branch has no upstream to push to."
				: behind > 0
					? "Pull first: your branch is behind its upstream."
					: pushing
						? "A push is already running."
						: null;

	const submoduleUpdateCount =
		submodules?.filter((entry) => !entry.initialized || entry.outOfSync).length ?? 0;
	const submodulesDirty = submodules?.some((entry) => entry.modified || entry.untracked) ?? false;
	const submodulesUpdateRefusal = submodulesDirty
		? SUBMODULE_DIRTY_TITLE
		: updatingSubmodules
			? "An update is already running."
			: null;

	function beginAction() {
		setActionError(null);
		setActionStatus(null);
	}

	async function handleSwitchBranch(event: ChangeEvent<HTMLSelectElement>) {
		const branch = event.target.value;
		if (branch === "" || branch === currentLocalBranch) return;

		beginAction();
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

	async function handleStageToggle(file: ChangedFile) {
		beginAction();
		setBusyPath(file.path);
		const result = fileHasStagedChanges(file)
			? await api.unstageFile(repo.id, file.path)
			: await api.stageFile(repo.id, file.path);
		setBusyPath(null);

		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}

		await reload();
	}

	async function handleStageAll() {
		beginAction();
		setStagingAll(true);
		const result = await api.stageAll(repo.id);
		setStagingAll(false);

		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}

		await reload();
	}

	async function handleCommit() {
		if (trimmedCommitMessage === "" || stagedCount === 0 || committing) return;

		beginAction();
		setCommitting(true);
		const result = await api.commitStaged(repo.id, trimmedCommitMessage);
		setCommitting(false);

		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}

		setCommitMessage("");
		setActionStatus(`Committed ${result.value.shortHash}`);
		await reload();
	}

	async function handlePull() {
		setPullDialogOpen(false);
		if (pullRefusal !== null) return;

		beginAction();
		setPulling(true);
		const result = await api.pullRepo(repo.id);
		setPulling(false);

		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}

		setActionStatus(`Pulled from ${pullTarget}`);
		await reload();
	}

	async function handlePush() {
		if (pushRefusal !== null) return;

		beginAction();
		setPushing(true);
		const result = await api.pushRepo(repo.id);
		setPushing(false);

		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}

		setActionStatus(`Pushed to ${pullTarget}`);
		await reload();
	}

	async function handleStash() {
		if (trackedChanges === 0 || stashing) return;

		beginAction();
		setStashing(true);
		const result = await api.stashPush(repo.id, "");
		setStashing(false);

		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}

		setActionStatus(result.value.message);
		await reload();
	}

	async function handleUpdateSubmodules() {
		if (submodulesUpdateRefusal !== null) return;

		const count = submoduleUpdateCount;
		beginAction();
		setUpdatingSubmodules(true);
		const result = await api.updateSubmodules(repo.id);
		setUpdatingSubmodules(false);

		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}

		setActionStatus(count === 1 ? "Updated 1 submodule" : `Updated ${count} submodules`);
		await reload();
	}

	async function handleFetch() {
		setFetching(true);
		beginAction();
		const result = await api.fetchRepo(repo.id);
		setFetching(false);

		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}

		await reload();
	}

	async function handleOpenCommit(hash: string) {
		beginAction();
		const result = await api.openCommit(repo.id, hash);
		if (!result.ok) setActionError(result.error.message);
	}

	async function handleOpenRemote() {
		beginAction();
		const result = await api.openRemote(repo.id);
		if (!result.ok) setActionError(result.error.message);
	}

	async function handleToggleFavourite() {
		beginAction();
		const result = await api.setFavourite(repo.id, !favourite);
		if (!result.ok) {
			setActionError(result.error.message);
			return;
		}
		setFavourite(result.value.favourite);
	}

	async function handleOpenInEditor() {
		beginAction();
		const result = await api.openRepo(repo.id, "editor");
		if (!result.ok) setActionError(result.error.message);
	}

	async function handleReveal() {
		beginAction();
		const result = await api.openRepo(repo.id, "fileManager");
		if (!result.ok) setActionError(result.error.message);
	}

	async function handleRemove() {
		beginAction();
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
		beginAction();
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
	const activeTab: ViewTab = tab === "submodules" && !showSubmodules ? "changes" : tab;
	const viewTabs: { id: ViewTab; label: string; count: number | null }[] = [
		{ id: "changes", label: "Changes", count: status === null ? null : files.length },
		{ id: "history", label: "History", count: null },
		...(showSubmodules
			? [{ id: "submodules" as const, label: "Submodules", count: submodules?.length ?? 0 }]
			: []),
	];

	function switchTab(next: ViewTab) {
		setTab(next);
		if (next === "submodules") return;
		const modes = DIFF_TABS.filter((entry) => entry.tab === next).map((entry) => entry.mode);
		if (next === "changes") {
			selectDiffMode(modes.includes(diffMode) ? diffMode : "working");
		} else if (selectedCommit === null && !modes.includes(diffMode)) {
			selectDiffMode("incoming");
		}
	}

	return (
		<div className="app-screen">
			<header className="sticky top-(--titlebar-inset) z-(--z-sticky) border-b border-rule bg-paper">
				<div className="mx-auto max-w-(--container) px-6 py-3">
					<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
						<ActionButton
							className={SECONDARY_BUTTON}
							icon={<Icon name="back" />}
							label="Back"
							onClick={onBack}
						/>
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
							<Menu
								label="Open"
								icon={<Icon name="external" />}
								className={SECONDARY_BUTTON}
								items={[
									{
										label: "Open in editor",
										icon: <Icon name="editor" />,
										onSelect: () => void handleOpenInEditor(),
									},
									{
										label: "Reveal",
										icon: <Icon name="reveal" />,
										onSelect: () => void handleReveal(),
									},
									{
										label: "Open remote",
										icon: <Icon name="external" />,
										onSelect: () => void handleOpenRemote(),
									},
								]}
							/>
							<ActionButton
								className={SECONDARY_BUTTON}
								icon={<Icon name="refresh" />}
								label="Refresh"
								onClick={() => void reload()}
							/>
							<Menu
								label="Sync"
								icon={
									fetching || pulling || pushing ? (
										<Spinner label={`Syncing ${repo.name}`} />
									) : (
										<Icon name="download" />
									)
								}
								className={PRIMARY_BUTTON}
								items={[
									{
										label: fetching ? "Fetching…" : "Fetch",
										icon: <Icon name="download" />,
										disabled: fetching,
										onSelect: () => void handleFetch(),
									},
									{
										label: pulling ? "Pulling…" : "Pull",
										icon: <Icon name="download" />,
										disabled: pullRefusal !== null,
										title: pullRefusal ?? pullConfirmLabel,
										onSelect: () => setPullDialogOpen(true),
									},
									{
										label: pushing ? "Pushing…" : "Push",
										icon: <Icon name="external" />,
										disabled: pushRefusal !== null,
										title: pushRefusal ?? `Push to ${pullTarget}`,
										onSelect: () => void handlePush(),
									},
								]}
							/>
							<SettingsButton />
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
				{actionStatus !== null && (
					<p role="status" className="mb-4 text-sm font-medium text-success">
						{actionStatus}
					</p>
				)}

				<div
					role="tablist"
					aria-label="Repository view"
					className="mb-4 flex flex-wrap gap-1 border-b border-rule-2"
				>
					{viewTabs.map((entry) => (
						<button
							key={entry.id}
							type="button"
							role="tab"
							aria-selected={entry.id === activeTab}
							onClick={() => switchTab(entry.id)}
							className={`-mb-px h-10 border-b-2 px-4 font-display text-sm font-medium transition-colors duration-(--dur-micro) ${entry.id === activeTab ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}
						>
							{entry.label}
							{entry.count !== null && (
								<span className="ml-2 text-xs text-muted tabular-nums">{entry.count}</span>
							)}
						</button>
					))}
				</div>
				<div
					className={
						activeTab === "submodules"
							? ""
							: "grid gap-6 lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]"
					}
				>
					<div className="min-w-0 space-y-6 self-start">
						{activeTab === "changes" && (
							<>
								<section className="min-w-0">
									<div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-rule-2 pb-2">
										<h2>Changed files</h2>
										<div className="flex items-center gap-2">
											{files.some(
												(file) => !fileHasStagedChanges(file) || file.workingStatus !== ".",
											) && (
												<button
													type="button"
													className={SMALL_BUTTON}
													disabled={stagingAll || busyPath !== null}
													onClick={() => void handleStageAll()}
												>
													{stagingAll && <Spinner label="Staging all files" />}
													{stagingAll ? "Staging…" : "Stage all"}
												</button>
											)}
											{trackedChanges > 0 && (
												<ConfirmButton
													small
													label={stashing ? "Stashing…" : "Stash changes"}
													confirmLabel={`Stash ${trackedChanges} file${trackedChanges === 1 ? "" : "s"}`}
													title={STASH_TITLE}
													disabled={stashing}
													onConfirm={() => void handleStash()}
												/>
											)}
											<span className="text-sm text-muted tabular-nums">
												{statusLoading && status === null ? "" : files.length}
											</span>
										</div>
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
											{files.map((file) => {
												const stageBusy = busyPath === file.path;
												const stageLabel = fileHasStagedChanges(file) ? "Unstage" : "Stage";
												const stageBusyLabel = fileHasStagedChanges(file) ? "Unstaging" : "Staging";

												return (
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
																className={`min-w-0 flex-1 rounded-input text-left font-outlier text-xs break-all underline decoration-dotted decoration-rule-2 underline-offset-2 transition-colors duration-(--dur-micro) hover:text-accent hover:decoration-accent ${
																	untrackedDiff?.path === file.path ? "text-accent" : "text-ink-2"
																}`}
															>
																{filePathLabel(file)}
															</button>
														) : (
															<span
																className="min-w-0 flex-1 font-outlier text-xs break-all text-ink-2"
																title={filePathLabel(file)}
															>
																{filePathLabel(file)}
															</span>
														)}
														{file.kind !== "conflicted" && (
															<button
																type="button"
																className={`${SMALL_BUTTON} shrink-0`}
																aria-label={`${stageLabel} ${filePathLabel(file)}`}
																title={
																	busyPath === null
																		? undefined
																		: "Wait for the current file operation to finish."
																}
																disabled={busyPath !== null}
																onClick={() => void handleStageToggle(file)}
															>
																{stageBusy && (
																	<Spinner label={`${stageBusyLabel} ${filePathLabel(file)}`} />
																)}
																{stageBusy ? `${stageBusyLabel}…` : stageLabel}
															</button>
														)}
													</li>
												);
											})}
										</ul>
									)}
								</section>

								<section aria-labelledby="commit-heading" className="min-w-0">
									<div className="mb-2 flex items-baseline justify-between border-b border-rule-2 pb-2">
										<h2 id="commit-heading">Commit</h2>
										<span className="text-sm text-muted tabular-nums">{stagedCount} staged</span>
									</div>
									<label
										htmlFor="commit-message"
										className="mb-1 block font-display text-xs text-muted"
									>
										Message
									</label>
									<textarea
										id="commit-message"
										value={commitMessage}
										maxLength={COMMIT_MESSAGE_MAX_LENGTH}
										rows={3}
										onChange={(event) => setCommitMessage(event.target.value)}
										className="block w-full resize-y rounded-input border border-rule-2 bg-paper px-2 py-1.5 font-outlier text-sm text-ink"
									/>
									<p className="mt-1 text-xs text-muted">
										Your configured git commit hooks run when you commit.
									</p>
									<button
										type="button"
										className={`${PRIMARY_BUTTON} mt-2`}
										disabled={commitRefusal !== null}
										title={commitRefusal ?? "Commit the staged changes"}
										onClick={() => void handleCommit()}
									>
										{committing ? (
											<Spinner label="Committing staged changes" />
										) : (
											<Icon name="plus" />
										)}
										{committing ? "Committing…" : "Commit staged changes"}
									</button>
								</section>
							</>
						)}

						{activeTab === "submodules" && showSubmodules && (
							<section aria-labelledby="submodules-heading" className="min-w-0">
								<div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-rule-2 pb-2">
									<h2 id="submodules-heading">Submodules</h2>
									<div className="flex items-center gap-2">
										{submodulesLoading && <Spinner label="Loading submodules" />}
										{submoduleUpdateCount > 0 && (
											<ConfirmButton
												small
												label={updatingSubmodules ? "Updating…" : "Update submodules"}
												confirmLabel={`Update ${submoduleUpdateCount} submodule${submoduleUpdateCount === 1 ? "" : "s"}`}
												title={submodulesUpdateRefusal ?? "Init and update submodules that need it"}
												icon="refresh"
												disabled={submodulesUpdateRefusal !== null}
												onConfirm={() => void handleUpdateSubmodules()}
											/>
										)}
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

						{activeTab === "history" && (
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
						)}
					</div>

					{activeTab !== "submodules" && (
						<section className="min-w-0" aria-label="Diff">
							<div
								role="group"
								aria-label="Diff mode"
								className="mb-3 inline-flex rounded-input border border-rule-2 bg-paper-2 p-0.5"
							>
								{DIFF_TABS.filter((tab) => tab.tab === activeTab).map((tab) => {
									const active = selectedCommit === null && tab.mode === diffMode;
									return (
										<button
											key={tab.mode}
											type="button"
											aria-pressed={active}
											onClick={() => selectDiffMode(tab.mode)}
											className={`h-6 rounded-input px-2 font-display text-xs font-medium transition-colors duration-(--dur-micro) ${
												active
													? "bg-paper text-ink shadow-(--shadow-card)"
													: "text-muted hover:text-ink"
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
					)}
				</div>
			</main>

			<ConfirmDialog
				open={pullDialogOpen}
				title={pullConfirmLabel}
				confirmLabel="Pull"
				onConfirm={() => void handlePull()}
				onCancel={() => setPullDialogOpen(false)}
			>
				Fast-forwards your current branch from {pullTarget}. Nothing is merged or rewritten.
			</ConfirmDialog>
		</div>
	);
}
