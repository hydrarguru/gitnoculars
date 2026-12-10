import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { BranchEntry, ChangedFile, DiffMode, RepoRef, RepoStatus } from "../shared/types";
import { api } from "./api";
import { DiffView, type DiffState } from "./DiffView";
import {
	aheadBehindLabel,
	branchLabel,
	filePathLabel,
	fileStatusLetter,
	relativeTime,
} from "./format";
import { Badge, Spinner } from "./StatusBadge";

const DIFF_TABS: { mode: DiffMode; label: string }[] = [
	{ mode: "working", label: "Working" },
	{ mode: "staged", label: "Staged" },
	{ mode: "incoming", label: "Incoming" },
	{ mode: "outgoing", label: "Outgoing" },
];

const PRIMARY_BUTTON =
	"inline-flex items-center justify-center gap-1.5 rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";
const SECONDARY_BUTTON =
	"inline-flex items-center justify-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";
const FOCUS_RING =
	"focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";

const FILE_LETTER_CLASSES: Record<ChangedFile["kind"], string> = {
	tracked:
		"border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
	untracked:
		"border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
	conflicted:
		"border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
};

function syncTone(status: RepoStatus): "neutral" | "warning" | "info" {
	if ((status.behind ?? 0) > 0) return "warning";
	if ((status.ahead ?? 0) > 0) return "info";
	return "neutral";
}

export function RepoDetail({ repo, onBack }: { repo: RepoRef; onBack: () => void }) {
	const [status, setStatus] = useState<RepoStatus | null>(null);
	const [statusLoading, setStatusLoading] = useState(true);
	const [statusError, setStatusError] = useState<string | null>(null);
	const [branches, setBranches] = useState<BranchEntry[] | null>(null);
	const [branchesError, setBranchesError] = useState<string | null>(null);
	const [switching, setSwitching] = useState(false);
	const [switchError, setSwitchError] = useState<string | null>(null);
	const [fetching, setFetching] = useState(false);
	const [actionError, setActionError] = useState<string | null>(null);
	const [diffMode, setDiffMode] = useState<DiffMode>("working");
	const [diffs, setDiffs] = useState<Partial<Record<DiffMode, DiffState>>>({});

	const statusToken = useRef(0);
	const branchToken = useRef(0);
	const diffTokens = useRef(new Map<DiffMode, number>());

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
			setStatus(null);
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

	const resetDiffs = useCallback(() => {
		diffTokens.current.clear();
		setDiffs({});
	}, []);

	const reload = useCallback(async () => {
		resetDiffs();
		await Promise.all([refreshStatus(), refreshBranches()]);
		void loadDiff(diffMode);
	}, [resetDiffs, refreshStatus, refreshBranches, loadDiff, diffMode]);

	useEffect(() => {
		void refreshStatus();
		void refreshBranches();
		void loadDiff("working");
	}, [refreshStatus, refreshBranches, loadDiff]);

	useEffect(() => {
		const onFocus = () => {
			void refreshStatus();
		};
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [refreshStatus]);

	const currentLocalBranch =
		branches?.find((branch) => branch.current && branch.kind === "local")?.name ?? "";
	const trackedChanges =
		status === null
			? 0
			: status.changes.staged + status.changes.modified + status.changes.conflicted;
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

		resetDiffs();
		await Promise.all([refreshStatus(), refreshBranches()]);
		void loadDiff(diffMode);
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

		resetDiffs();
		await Promise.all([refreshStatus(), refreshBranches()]);
		void loadDiff(diffMode);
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
		setDiffMode(mode);
		if (diffs[mode] === undefined) void loadDiff(mode);
	}

	const files = status?.files ?? [];

	return (
		<div className="min-h-screen">
			<header className="sticky top-0 z-10 border-b border-neutral-200 bg-white/95 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/95">
				<div className="mx-auto max-w-7xl px-5 py-3">
					<div className="flex flex-wrap items-start gap-x-3 gap-y-2">
						<button type="button" className={SECONDARY_BUTTON} onClick={onBack}>
							Back
						</button>
						<div className="min-w-0 flex-1">
							<h1 className="truncate text-lg font-semibold tracking-tight">{repo.name}</h1>
							<p
								className="truncate font-mono text-xs text-neutral-500 dark:text-neutral-400"
								title={repo.path}
							>
								{repo.path}
							</p>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<button
								type="button"
								className={PRIMARY_BUTTON}
								onClick={() => void handleFetch()}
								disabled={fetching}
							>
								{fetching && <Spinner label={`Fetching ${repo.name}`} />}
								{fetching ? "Fetching…" : "Fetch"}
							</button>
							<button type="button" className={SECONDARY_BUTTON} onClick={() => void reload()}>
								Refresh
							</button>
							<button
								type="button"
								className={`${SECONDARY_BUTTON} text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950`}
								onClick={() => void handleRemove()}
							>
								Remove
							</button>
						</div>
					</div>

					<div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2">
						<div className="min-w-0 sm:w-72">
							<label
								htmlFor="branch-picker"
								className="mb-1 block text-xs font-medium text-neutral-500 dark:text-neutral-400"
							>
								Branch
							</label>
							<select
								id="branch-picker"
								value={currentLocalBranch}
								disabled={branchPickerDisabled}
								onChange={(event) => void handleSwitchBranch(event)}
								className="w-full rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm text-neutral-800 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:focus-visible:ring-blue-400"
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
								<p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
									Commit or stash tracked changes to switch branches.
								</p>
							)}
							{switching && (
								<p className="mt-1 flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
									<Spinner label="Switching branch" />
									Switching…
								</p>
							)}
							{switchError !== null && (
								<p role="alert" className="mt-1 text-xs break-words text-red-700 dark:text-red-400">
									{switchError}
								</p>
							)}
							{branchesError !== null && (
								<p role="alert" className="mt-1 text-xs break-words text-red-700 dark:text-red-400">
									{branchesError}
								</p>
							)}
						</div>

						<div className="flex flex-wrap items-center gap-2 pb-1.5">
							{status === null ? (
								<span className="text-sm text-neutral-500 dark:text-neutral-400">—</span>
							) : (
								<>
									<span className="text-sm text-neutral-500 dark:text-neutral-400">On</span>
									<span className="text-sm font-medium">{branchLabel(status)}</span>
									{status.detached && <Badge tone="warning">detached</Badge>}
									<Badge tone={syncTone(status)}>{aheadBehindLabel(status)}</Badge>
									<span className="text-xs text-neutral-500 dark:text-neutral-400">
										Fetched {relativeTime(status.lastFetch)}
									</span>
								</>
							)}
							{statusLoading && <Spinner label="Loading repository status" />}
						</div>
					</div>
				</div>
			</header>

			<main className="mx-auto max-w-7xl px-5 py-4">
				{actionError !== null && (
					<div
						role="alert"
						className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm break-words text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
					>
						{actionError}
					</div>
				)}

				<div className="grid gap-4 lg:grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
					<section className="min-w-0 self-start">
						<div className="mb-2 flex items-baseline justify-between">
							<h2 className="text-sm font-medium">Changed files</h2>
							<span className="text-xs text-neutral-500 dark:text-neutral-400">
								{statusLoading && status === null ? "" : files.length}
							</span>
						</div>

						{statusError !== null ? (
							<p
								role="alert"
								className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm break-words text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400"
							>
								{statusError}
							</p>
						) : statusLoading && status === null ? (
							<div className="flex items-center gap-2 px-1 py-2 text-sm text-neutral-500 dark:text-neutral-400">
								<Spinner label="Loading changed files" />
								Loading…
							</div>
						) : files.length === 0 ? (
							<p className="rounded-lg border border-neutral-200 px-3 py-6 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
								No changes
							</p>
						) : (
							<ul className="divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-900">
								{files.map((file) => (
									<li
										key={`${file.origPath ?? ""}:${file.path}`}
										className="flex items-start gap-2 px-2.5 py-2"
									>
										<span
											aria-hidden="true"
											className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded border font-mono text-[11px] font-semibold ${FILE_LETTER_CLASSES[file.kind]}`}
										>
											{fileStatusLetter(file)}
										</span>
										<span
											className="min-w-0 font-mono text-xs break-all text-neutral-700 dark:text-neutral-300"
											title={filePathLabel(file)}
										>
											{filePathLabel(file)}
										</span>
									</li>
								))}
							</ul>
						)}
					</section>

					<section className="min-w-0" aria-label="Diff">
						<div
							role="group"
							aria-label="Diff mode"
							className="mb-2 flex flex-wrap gap-1 rounded-lg border border-neutral-200 bg-white p-1 dark:border-neutral-800 dark:bg-neutral-900"
						>
							{DIFF_TABS.map((tab) => {
								const active = tab.mode === diffMode;
								return (
									<button
										key={tab.mode}
										type="button"
										aria-pressed={active}
										onClick={() => selectDiffMode(tab.mode)}
										className={`rounded-md px-2.5 py-1 text-sm font-medium transition-colors ${FOCUS_RING} ${
											active
												? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
												: "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
										}`}
									>
										{tab.label}
									</button>
								);
							})}
						</div>

						<div className="min-w-0 rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
							<div className="min-w-0 overflow-x-auto p-2">
								<DiffView state={diffs[diffMode]} />
							</div>
						</div>
					</section>
				</div>
			</main>
		</div>
	);
}
