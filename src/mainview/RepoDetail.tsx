import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { trackedChangeCount } from "../shared/changes";
import type {
	BranchEntry,
	ChangedFile,
	CommitEntry,
	DiffMode,
	RepoRef,
	RepoStatus,
} from "../shared/types";
import { api } from "./api";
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

export function RepoDetail({ repo, onBack }: { repo: RepoRef; onBack: () => void }) {
	const [status, setStatus] = useState<RepoStatus | null>(null);
	const [statusLoading, setStatusLoading] = useState(true);
	const [statusError, setStatusError] = useState<string | null>(null);
	const [branches, setBranches] = useState<BranchEntry[] | null>(null);
	const [branchesError, setBranchesError] = useState<string | null>(null);
	const [commits, setCommits] = useState<CommitEntry[] | null>(null);
	const [commitsLoading, setCommitsLoading] = useState(true);
	const [commitsError, setCommitsError] = useState<string | null>(null);
	const [hasMoreCommits, setHasMoreCommits] = useState(false);
	const [loadingMoreCommits, setLoadingMoreCommits] = useState(false);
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
	const commitToken = useRef(0);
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

	const refreshCommits = useCallback(async () => {
		const token = commitToken.current + 1;
		commitToken.current = token;
		setCommitsLoading(true);

		const result = await api.listCommits(repo.id, 0);
		if (commitToken.current !== token) return;

		setCommitsLoading(false);
		if (result.ok) {
			setCommits(result.value.commits);
			setHasMoreCommits(result.value.hasMore);
			setCommitsError(null);
		} else {
			setCommitsError(result.error.message);
		}
	}, [repo.id]);

	const loadMoreCommits = useCallback(async () => {
		if (commits === null || loadingMoreCommits || commitsLoading) return;

		const token = commitToken.current;
		setLoadingMoreCommits(true);
		const result = await api.listCommits(repo.id, commits.length);
		setLoadingMoreCommits(false);
		if (commitToken.current !== token) return;

		if (!result.ok) {
			setCommitsError(result.error.message);
			return;
		}

		setCommitsError(null);
		setCommits((previous) => [...(previous ?? []), ...result.value.commits]);
		setHasMoreCommits(result.value.hasMore);
	}, [commits, commitsLoading, loadingMoreCommits, repo.id]);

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
		await Promise.all([refreshStatus(), refreshBranches(), refreshCommits()]);
		void loadDiff(diffMode);
	}, [resetDiffs, refreshStatus, refreshBranches, refreshCommits, loadDiff, diffMode]);

	useEffect(() => {
		void refreshStatus();
		void refreshBranches();
		void refreshCommits();
		void loadDiff("working");
	}, [refreshStatus, refreshBranches, refreshCommits, loadDiff]);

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

	function selectDiffMode(mode: DiffMode) {
		untrackedToken.current += 1;
		setUntrackedDiff(null);
		setDiffMode(mode);
		if (diffs[mode] === undefined) void loadDiff(mode);
	}

	const files = status?.files ?? [];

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

				<div className="grid gap-6 lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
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

						<section aria-labelledby="commits-heading">
							<div className="mb-2 flex items-baseline justify-between gap-3 border-b border-rule-2 pb-2">
								<h2 id="commits-heading">Commits</h2>
								<div className="flex items-center gap-2">
									{commitsLoading && <Spinner label="Loading commits" />}
									{commits !== null && commits.length > 0 && (
										<span className="text-sm text-muted tabular-nums">
											{commits.length}
											{hasMoreCommits ? "+" : ""}
										</span>
									)}
								</div>
							</div>

							{commitsError !== null && (
								<p role="alert" className={`mb-3 ${NOTICE_ERROR}`}>
									{commitsError}
								</p>
							)}

							{commits === null ? (
								commitsLoading && (
									<div className="flex items-center gap-2 py-3 text-sm text-muted">
										<Spinner label="Loading commits" />
										Loading commits…
									</div>
								)
							) : commits.length === 0 ? (
								<p className="py-4 text-sm text-muted">No commits on this branch yet.</p>
							) : (
								<>
									<ul>
										{commits.map((commit) => (
											<li key={commit.hash} className="border-b border-rule py-2">
												<div className="flex items-baseline gap-2">
													<button
														type="button"
														className="shrink-0 cursor-pointer rounded-input font-outlier text-xs text-muted underline decoration-dotted decoration-rule-2 underline-offset-2 transition-colors duration-(--dur-micro) hover:text-accent hover:decoration-accent"
														title={`Open ${commit.shortHash} in your browser`}
														aria-label={`Open commit ${commit.shortHash} in your browser`}
														onClick={() => void handleOpenCommit(commit.hash)}
													>
														{commit.shortHash}
													</button>
													<span
														className="min-w-0 flex-1 truncate text-sm text-ink-2"
														title={commit.subject}
													>
														{commit.subject}
													</span>
												</div>
												<p
													className="mt-0.5 truncate text-xs text-muted"
													title={new Date(commit.committedAt).toLocaleString()}
												>
													{commit.author} · {relativeTime(commit.committedAt)}
												</p>
											</li>
										))}
									</ul>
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
								const active = tab.mode === diffMode;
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

						<div className="min-w-0 overflow-x-auto">
							<DiffView state={untrackedDiff !== null ? untrackedDiff.state : diffs[diffMode]} />
						</div>
					</section>
				</div>
			</main>
		</div>
	);
}
