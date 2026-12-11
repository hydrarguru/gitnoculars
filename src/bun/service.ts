import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { trackedChangeCount } from "../shared/changes";
import { mapWithConcurrency } from "../shared/concurrency";
import { fail, normalizeTopLevel, repoName } from "../shared/paths";
import type {
	AppFailure,
	BranchEntry,
	CommitGraphPage,
	DiffMode,
	DiffPatch,
	DiffResult,
	FetchAllResult,
	FetchDone,
	FetchOutcome,
	FetchProgress,
	RepoId,
	RepoRef,
	RepoStatus,
	Result,
	SubmoduleEntry,
	SubmoduleFlags,
	SwitchResult,
} from "../shared/types";
import { GRAPH_PAGE_SIZE, commitGraphArgs, parseGraphLog } from "./commits";
import { commitWebUrl, remoteWebUrl } from "./remote";
import { diffArgs, isDiffMode, trimToLastLine } from "./diff";
import { parseProgressLine } from "./fetchProgress";
import {
	FETCH_TIMEOUT_MS,
	MAX_DIFF_BYTES,
	READ_TIMEOUT_MS,
	createGitRunner,
	firstLine,
	type GitRunner,
} from "./git";
import { localNameFor, parseForEachRef, selectBranches, switchArgs } from "./branches";
import { fetchHeadMtimeMs, parseStatus } from "./status";
import { parseSubmoduleStatus, submoduleStatusArgs } from "./submodules";
import type { RepoStore, StoredRepo } from "./store";
import { findUntrackedEntry, untrackedDiff } from "./untracked";

export interface ServiceDeps {
	gitPath: string | null;
	store: RepoStore;
	platform?: NodeJS.Platform;
}

export interface FetchNotifier {
	progress(progress: FetchProgress): void;
	done(done: FetchDone): void;
}

const GIT_MISSING =
	"Git was not found on this system. Install Git, make sure it is on PATH, then restart Gitnoculars.";
const FETCH_CONCURRENCY = 3;
const FETCH_PROGRESS_INTERVAL_MS = 100;

function toRepoRef(repo: StoredRepo, platform: NodeJS.Platform): RepoRef {
	return {
		id: repo.id,
		name: repoName(repo.path, platform),
		path: repo.path,
		favourite: repo.favourite === true,
	};
}

export class GitnocularsService {
	private readonly store: RepoStore;
	private readonly platform: NodeJS.Platform;
	private readonly locks = new Map<RepoId, Promise<unknown>>();
	private runner: GitRunner | null;
	private notifier: FetchNotifier | null = null;

	constructor(deps: ServiceDeps) {
		this.store = deps.store;
		this.platform = deps.platform ?? process.platform;
		this.runner = deps.gitPath ? createGitRunner(deps.gitPath) : null;
	}

	setFetchNotifier(notifier: FetchNotifier | null): void {
		this.notifier = notifier;
	}

	private withRepoLock<T>(id: RepoId, task: () => Promise<T>): Promise<T> {
		const previous = this.locks.get(id) ?? Promise.resolve();
		const run = previous.then(task, task);
		this.locks.set(id, run);
		return run;
	}

	private gitMissing(): Result<never> {
		return fail("git_not_found", GIT_MISSING);
	}

	private async resolveRepo(id: RepoId): Promise<Result<{ repo: StoredRepo; runner: GitRunner }>> {
		const listed = await this.store.list();
		if (!listed.ok) return listed;

		const repo = listed.value.find((entry) => entry.id === id);
		if (!repo) return fail("unknown_repo", `No repository with id "${id}".`);

		const runner = this.runner;
		if (!runner) return this.gitMissing();

		const info = await stat(repo.path).catch(() => null);
		if (!info?.isDirectory()) {
			return fail(
				"path_missing",
				`${repo.path} no longer exists. Remove it from Gitnoculars or reconnect the folder.`,
			);
		}

		return { ok: true, value: { repo, runner } };
	}

	async addRepo(inputPath: string): Promise<Result<RepoRef>> {
		if (typeof inputPath !== "string" || inputPath.trim().length === 0) {
			return fail("invalid_path", "Choose a folder to add.");
		}
		if (!isAbsolute(inputPath)) {
			return fail("invalid_path", `${inputPath} is not an absolute folder path.`);
		}

		const info = await stat(inputPath).catch(() => null);
		if (!info?.isDirectory()) {
			return fail("invalid_path", `${inputPath} is not a folder that exists.`);
		}

		const runner = this.runner;
		if (!runner) return this.gitMissing();

		const probe = await runner.run(["rev-parse", "--show-toplevel"], {
			cwd: inputPath,
			timeoutMs: READ_TIMEOUT_MS,
			readOnly: true,
		});
		if (probe.timedOut) {
			return fail(
				"timeout",
				`Git did not answer within ${READ_TIMEOUT_MS / 1000} s for ${inputPath}.`,
			);
		}
		if (probe.exitCode !== 0) {
			return fail("not_a_repo", `${inputPath} is not inside a git work tree.`);
		}

		const topLevel = normalizeTopLevel(probe.stdout, this.platform);
		if (topLevel.length === 0) {
			return fail("not_a_repo", `${inputPath} is not inside a git work tree.`);
		}

		const saved = await this.store.add(topLevel);
		if (!saved.ok) return saved;

		return { ok: true, value: toRepoRef(saved.value, this.platform) };
	}

	async listRepos(): Promise<Result<RepoRef[]>> {
		const listed = await this.store.list();
		if (!listed.ok) return listed;
		return {
			ok: true,
			value: listed.value.map((repo) => toRepoRef(repo, this.platform)),
		};
	}

	async removeRepo(id: RepoId): Promise<Result<void>> {
		return this.store.remove(id);
	}

	async setFavourite(id: RepoId, favourite: boolean): Promise<Result<RepoRef>> {
		const updated = await this.store.setFavourite(id, favourite);
		if (!updated.ok) return updated;
		return { ok: true, value: toRepoRef(updated.value, this.platform) };
	}

	async repoPath(id: RepoId): Promise<Result<string>> {
		const listed = await this.store.list();
		if (!listed.ok) return listed;

		const repo = listed.value.find((entry) => entry.id === id);
		if (!repo) return fail("unknown_repo", `No repository with id "${id}".`);
		return { ok: true, value: repo.path };
	}

	async getStatus(id: RepoId): Promise<Result<RepoStatus>> {
		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		const { repo, runner } = resolved.value;

		const output = await runner.run(["status", "--porcelain=v2", "--branch", "-z"], {
			cwd: repo.path,
			timeoutMs: READ_TIMEOUT_MS,
			readOnly: true,
		});
		if (output.timedOut) {
			return fail(
				"timeout",
				`git status timed out after ${READ_TIMEOUT_MS / 1000} s for ${repo.path}.`,
			);
		}
		if (output.exitCode !== 0) {
			return { ok: false, error: classifyGitFailure(output.stderr, repo.path, "status_failed") };
		}

		const lastFetch = await fetchHeadMtimeMs(repo.path);
		return { ok: true, value: { ...parseStatus(output.stdout), lastFetch } };
	}

	async getSubmodules(id: RepoId): Promise<Result<SubmoduleEntry[]>> {
		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		const { repo, runner } = resolved.value;

		const output = await runner.run(submoduleStatusArgs(), {
			cwd: repo.path,
			timeoutMs: READ_TIMEOUT_MS,
			readOnly: true,
		});
		if (output.timedOut) {
			return fail(
				"timeout",
				`git submodule status timed out after ${READ_TIMEOUT_MS / 1000} s for ${repo.path}.`,
			);
		}
		if (output.exitCode !== 0) {
			return { ok: false, error: classifyGitFailure(output.stderr, repo.path, "status_failed") };
		}

		const status = await this.getStatus(id);
		if (!status.ok) return status;

		const flagsByPath = new Map<string, SubmoduleFlags>();
		for (const file of status.value.files) {
			if (file.submodule) flagsByPath.set(file.path, file.submodule);
		}

		const entries: SubmoduleEntry[] = parseSubmoduleStatus(output.stdout).map((entry) => {
			const flags = flagsByPath.get(entry.path);
			return {
				path: entry.path,
				absolutePath: resolve(repo.path, entry.path),
				commit: entry.commit,
				initialized: entry.initialized,
				outOfSync: entry.outOfSync || flags?.commitChanged === true,
				modified: flags?.modified === true,
				untracked: flags?.untracked === true,
			};
		});
		entries.sort((left, right) => left.path.localeCompare(right.path));

		return { ok: true, value: entries };
	}

	async fetchRepo(id: RepoId): Promise<Result<void>> {
		return this.withRepoLock(id, async () => {
			const result = await this.runFetch(id);
			this.notifier?.done({ id, ok: result.ok });
			return result;
		});
	}

	private async runFetch(id: RepoId): Promise<Result<void>> {
		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		const { repo, runner } = resolved.value;

		const notifier = this.notifier;
		let lastEmittedAt = 0;
		const onLine = (line: string) => {
			if (!notifier) return;
			const parsed = parseProgressLine(line);
			if (!parsed) return;
			const now = Date.now();
			if (now - lastEmittedAt < FETCH_PROGRESS_INTERVAL_MS) return;
			lastEmittedAt = now;
			notifier.progress({ id, phase: parsed.phase, percent: parsed.percent });
		};

		const output = await runner.runStreaming(
			["fetch", "--prune", "--progress"],
			{
				cwd: repo.path,
				timeoutMs: FETCH_TIMEOUT_MS,
				readOnly: false,
			},
			onLine,
		);
		if (output.timedOut) {
			return fail("timeout", `Fetching ${repo.path} timed out after ${FETCH_TIMEOUT_MS / 1000} s.`);
		}
		if (output.exitCode !== 0) {
			const specific = classifyGitFailure(output.stderr, repo.path, "fetch_failed");
			return {
				ok: false,
				error:
					specific.code === "fetch_failed"
						? {
								code: "fetch_failed",
								message: `Fetch failed: ${firstLine(output.stderr) || "git exited with an error."}`,
							}
						: specific,
			};
		}

		return { ok: true, value: undefined };
	}

	async fetchAll(): Promise<FetchAllResult> {
		const listed = await this.store.list();
		if (!listed.ok) return { results: [], error: listed.error };
		if (!this.runner)
			return { results: [], error: { code: "git_not_found", message: GIT_MISSING } };

		const ids = listed.value.map((repo) => repo.id);
		const results = await mapWithConcurrency(ids, FETCH_CONCURRENCY, async (id) => {
			const fetched = await this.fetchRepo(id);
			const outcome: FetchOutcome = fetched.ok
				? { id, ok: true }
				: { id, ok: false, error: fetched.error };
			return outcome;
		});

		return { results };
	}

	async listBranches(id: RepoId): Promise<Result<BranchEntry[]>> {
		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		const { repo, runner } = resolved.value;

		const format =
			"%(refname:short)%00%(refname)%00%(HEAD)%00%(upstream:short)%00%(objectname:short)%00%(symref)";
		const output = await runner.run(
			["for-each-ref", `--format=${format}`, "refs/heads", "refs/remotes"],
			{ cwd: repo.path, timeoutMs: READ_TIMEOUT_MS, readOnly: true },
		);
		if (output.timedOut) {
			return fail(
				"timeout",
				`Listing branches timed out after ${READ_TIMEOUT_MS / 1000} s for ${repo.path}.`,
			);
		}
		if (output.exitCode !== 0) {
			return { ok: false, error: classifyGitFailure(output.stderr, repo.path, "status_failed") };
		}

		return { ok: true, value: selectBranches(parseForEachRef(output.stdout)) };
	}

	private async originUrl(repo: StoredRepo, runner: GitRunner): Promise<string | null> {
		const output = await runner.run(["config", "--get", "remote.origin.url"], {
			cwd: repo.path,
			timeoutMs: READ_TIMEOUT_MS,
			readOnly: true,
		});
		if (output.timedOut || output.exitCode !== 0) return null;
		const [url = ""] = output.stdout.trim().split(/\r?\n/, 1);
		return url.length > 0 ? url : null;
	}

	async getCommitGraph(id: RepoId, offset = 0, all = true): Promise<Result<CommitGraphPage>> {
		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		const { repo, runner } = resolved.value;

		const head = await runner.run(["rev-parse", "--verify", "--quiet", "HEAD"], {
			cwd: repo.path,
			timeoutMs: READ_TIMEOUT_MS,
			readOnly: true,
		});
		if (head.timedOut) {
			return fail("timeout", `Reading ${repo.path} timed out after ${READ_TIMEOUT_MS / 1000} s.`);
		}
		if (head.exitCode !== 0) {
			return { ok: true, value: { commits: [], hasMore: false } };
		}

		const skip = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
		const output = await runner.run(commitGraphArgs(skip, all), {
			cwd: repo.path,
			timeoutMs: READ_TIMEOUT_MS,
			readOnly: true,
		});
		if (output.timedOut) {
			return fail(
				"timeout",
				`Listing commits timed out after ${READ_TIMEOUT_MS / 1000} s for ${repo.path}.`,
			);
		}
		if (output.exitCode !== 0) {
			return { ok: false, error: classifyGitFailure(output.stderr, repo.path, "status_failed") };
		}

		const commits = parseGraphLog(output.stdout);
		const hasMore = commits.length > GRAPH_PAGE_SIZE;
		return {
			ok: true,
			value: {
				commits: hasMore ? commits.slice(0, GRAPH_PAGE_SIZE) : commits,
				hasMore,
			},
		};
	}

	async getCommitDiff(id: RepoId, hash: string): Promise<Result<DiffPatch>> {
		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		if (!/^[0-9a-f]{7,64}$/i.test(hash)) {
			return fail("invalid_commit", `"${hash}" is not a commit hash.`);
		}

		const { repo, runner } = resolved.value;
		const output = await runner.run(
			["show", "--no-color", "--no-ext-diff", "--format=", hash, "--"],
			{
				cwd: repo.path,
				timeoutMs: READ_TIMEOUT_MS,
				readOnly: true,
				maxStdout: MAX_DIFF_BYTES,
			},
		);
		if (output.timedOut) {
			return fail(
				"timeout",
				`git show timed out after ${READ_TIMEOUT_MS / 1000} s for ${repo.path}.`,
			);
		}
		if (output.exitCode !== 0 && !output.truncated) {
			return { ok: false, error: classifyGitFailure(output.stderr, repo.path, "diff_failed") };
		}

		return {
			ok: true,
			value: {
				patch: output.truncated ? trimToLastLine(output.stdout) : output.stdout,
				truncated: output.truncated,
			},
		};
	}

	async getCommitUrl(id: RepoId, hash: string): Promise<Result<string>> {
		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		if (!/^[0-9a-f]{7,64}$/i.test(hash)) {
			return fail("invalid_commit", `"${hash}" is not a commit hash.`);
		}

		const { repo, runner } = resolved.value;
		const url = commitWebUrl(await this.originUrl(repo, runner), hash);
		if (url === null) {
			return fail("no_web_remote", "This repository has no web remote to open commits on.");
		}
		return { ok: true, value: url };
	}

	async getRemoteUrl(id: RepoId): Promise<Result<string>> {
		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		const { repo, runner } = resolved.value;

		const url = remoteWebUrl(await this.originUrl(repo, runner));
		if (url === null) {
			return fail("no_web_remote", "This repository has no web remote to open in a browser.");
		}
		return { ok: true, value: url };
	}

	async switchBranch(id: RepoId, branch: string): Promise<Result<SwitchResult>> {
		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		const { repo, runner } = resolved.value;

		const listed = await this.listBranches(id);
		if (!listed.ok) return listed;

		const target = listed.value.find((entry) => entry.name === branch);
		if (!target) {
			return fail(
				"unknown_branch",
				`"${branch}" is not a branch of this repository. Refresh the branch list and try again.`,
			);
		}

		const status = await this.getStatus(id);
		if (!status.ok) return status;
		const trackedChanges = trackedChangeCount(status.value.changes);
		if (trackedChanges > 0) {
			return fail(
				"dirty_tree",
				`Cannot switch branches: ${trackedChanges} file(s) have uncommitted tracked changes in ${repo.path}. Commit or stash them in your terminal first.`,
			);
		}

		const output = await runner.run(switchArgs(target), {
			cwd: repo.path,
			timeoutMs: READ_TIMEOUT_MS,
			readOnly: false,
		});
		if (output.timedOut) {
			return fail(
				"timeout",
				`Switching branches timed out after ${READ_TIMEOUT_MS / 1000} s for ${repo.path}.`,
			);
		}
		if (output.exitCode !== 0) {
			const specific = classifyGitFailure(output.stderr, repo.path, "switch_failed");
			return {
				ok: false,
				error:
					specific.code === "switch_failed"
						? {
								code: "switch_failed",
								message: `Git could not switch branches: ${firstLine(output.stderr) || "unknown error"}`,
							}
						: specific,
			};
		}

		return { ok: true, value: { branch: localNameFor(target) } };
	}

	async getDiff(id: RepoId, mode: DiffMode): Promise<Result<DiffResult>> {
		if (!isDiffMode(mode)) return fail("diff_failed", `Unknown diff mode "${String(mode)}".`);

		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		const { repo, runner } = resolved.value;

		if (mode === "incoming" || mode === "outgoing") {
			const status = await this.getStatus(id);
			if (!status.ok) return status;
			if (status.value.upstream === null) {
				return fail(
					"no_upstream",
					"This branch has no upstream, so there is nothing to compare against.",
				);
			}
		}

		const output = await runner.run(diffArgs(mode), {
			cwd: repo.path,
			timeoutMs: READ_TIMEOUT_MS,
			readOnly: true,
			maxStdout: MAX_DIFF_BYTES,
		});
		if (output.timedOut) {
			return fail(
				"timeout",
				`git diff timed out after ${READ_TIMEOUT_MS / 1000} s for ${repo.path}.`,
			);
		}
		if (output.exitCode !== 0 && !output.truncated) {
			return { ok: false, error: classifyGitFailure(output.stderr, repo.path, "diff_failed") };
		}

		return {
			ok: true,
			value: {
				mode,
				patch: output.truncated ? trimToLastLine(output.stdout) : output.stdout,
				truncated: output.truncated,
			},
		};
	}

	async getUntrackedDiff(id: RepoId, path: string): Promise<Result<DiffResult>> {
		if (typeof path !== "string" || path.length === 0) {
			return fail("invalid_path", "Choose an untracked file from the changed files list.");
		}

		const resolved = await this.resolveRepo(id);
		if (!resolved.ok) return resolved;
		const { repo } = resolved.value;

		const status = await this.getStatus(id);
		if (!status.ok) return status;

		const entry = findUntrackedEntry(status.value.files, path);
		if (entry === null) {
			return fail(
				"invalid_path",
				`"${path}" is not an untracked file in ${repo.path}. Refresh the repository and try again.`,
			);
		}

		return untrackedDiff(repo.path, entry.path);
	}
}

export function classifyGitFailure(
	stderr: string,
	path: string,
	fallback: AppFailure["code"],
): AppFailure {
	if (/dubious ownership/i.test(stderr)) {
		return {
			code: "ownership",
			message: `Git refuses ${path} because it is owned by another user. Mark it safe first: git config --global --add safe.directory "${path}"`,
		};
	}
	if (/not a git repository/i.test(stderr)) {
		return {
			code: "not_a_repo",
			message: `${path} is no longer a git work tree. Remove it from Gitnoculars or reconnect the folder.`,
		};
	}
	return { code: fallback, message: firstLine(stderr) || "git exited with an error." };
}
