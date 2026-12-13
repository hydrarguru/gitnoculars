import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { trackedChangeCount } from "../shared/changes";
import { mapWithConcurrency } from "../shared/concurrency";
import { fail, normalizeTopLevel, repoName } from "../shared/paths";
import type {
	AppFailure,
	BranchEntry,
	CommitGraphPage,
	CommitResult,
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
	StashResult,
	SubmoduleEntry,
	SubmoduleFlags,
	SwitchResult,
} from "../shared/types";
import { GRAPH_PAGE_SIZE, commitGraphArgs, parseGraphLog } from "./commits";
import { AuditLog } from "./audit";
import {
	WRITE_TIMEOUTS,
	commitArgs,
	fetchArgs,
	pullArgs,
	pushArgs,
	stageAllArgs,
	stageArgs,
	stashPushArgs,
	submoduleUpdateArgs,
	switchArgs,
	unstageArgs,
	type WriteOperation,
} from "./commands";
import { commitWebUrl, remoteWebUrl } from "./remote";
import { diffArgs, isDiffMode, trimToLastLine } from "./diff";
import { parseProgressLine } from "./fetchProgress";
import {
	MAX_DIFF_BYTES,
	READ_TIMEOUT_MS,
	createGitRunner,
	firstLine,
	type GitRunOutput,
	type GitRunner,
} from "./git";
import { localNameFor, parseForEachRef, selectBranches } from "./branches";
import { fetchHeadMtimeMs, parseStatus } from "./status";
import { parseSubmoduleStatus, submoduleStatusArgs } from "./submodules";
import type { RepoStore, StoredRepo } from "./store";
import { findUntrackedEntry, untrackedDiff } from "./untracked";

export interface ServiceDeps {
	gitPath: string | null;
	store: RepoStore;
	auditFile?: string;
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
const MAX_FAILURE_MESSAGE_CHARS = 1000;
const MAX_COMMIT_MESSAGE_CHARS = 5000;
const CREDENTIAL_FAILURE =
	/could not read Username|Authentication failed|terminal prompts disabled|Permission denied \(publickey\)|Host key verification failed/i;

function gitFailureMessage(stdout: string, stderr: string): string {
	const combined = `${stdout}\n${stderr}`.trim();
	return combined.length === 0
		? "git exited with an error."
		: combined.slice(0, MAX_FAILURE_MESSAGE_CHARS);
}

function writeFailure(
	stdout: string,
	stderr: string,
	path: string,
	code: AppFailure["code"],
	credentials = false,
): AppFailure {
	const specific = classifyGitFailure(stderr, path, code);
	if (specific.code !== code) return specific;
	if (credentials && CREDENTIAL_FAILURE.test(stderr)) {
		const line = firstLine(stderr);
		const hint = line.length > 0 ? ` Git said: ${line}` : "";
		return {
			code,
			message: `Git could not authenticate. Set up a credential helper or SSH key in a terminal.${hint}`,
		};
	}
	return { code, message: gitFailureMessage(stdout, stderr) };
}

function writePathFailure(path: string): Result<never> | null {
	if (typeof path !== "string" || path.trim().length === 0) {
		return fail("invalid_path", "Choose a file from the changed files list.");
	}
	if (path.includes("\0")) {
		return fail("invalid_path", "That is not a valid file path.");
	}
	return null;
}

function conflictFailure(path: string): Result<never> {
	return fail(
		"dirty_tree",
		`${path} has unresolved conflicts. Resolve them in your terminal first.`,
	);
}

function commitMessageFailure(message: string): Result<never> | null {
	if (typeof message !== "string" || message.trim().length === 0) {
		return fail("commit_failed", "Write a commit message first.");
	}
	const trimmed = message.trim();
	if (trimmed.includes("\0") || trimmed.length > MAX_COMMIT_MESSAGE_CHARS) {
		return fail(
			"commit_failed",
			`The commit message is not valid. Keep it under ${MAX_COMMIT_MESSAGE_CHARS} characters and remove control characters.`,
		);
	}
	return null;
}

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
	private readonly audit: AuditLog | null;
	private readonly locks = new Map<RepoId, Promise<unknown>>();
	private runner: GitRunner | null;
	private notifier: FetchNotifier | null = null;

	constructor(deps: ServiceDeps) {
		this.store = deps.store;
		this.platform = deps.platform ?? process.platform;
		this.audit = deps.auditFile ? new AuditLog(deps.auditFile) : null;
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

	private withWrite<T>(
		id: RepoId,
		task: (repo: StoredRepo, runner: GitRunner) => Promise<Result<T>>,
	): Promise<Result<T>> {
		return this.withRepoLock(id, async () => {
			const resolved = await this.resolveRepo(id);
			if (!resolved.ok) return resolved;
			return task(resolved.value.repo, resolved.value.runner);
		});
	}

	private async recordWrite(
		repo: StoredRepo,
		operation: WriteOperation,
		args: string[],
		ok: boolean,
	): Promise<void> {
		await this.audit?.record({
			at: new Date().toISOString(),
			repo: repo.path,
			operation,
			args,
			ok,
		});
	}

	private async runWrite(
		repo: StoredRepo,
		runner: GitRunner,
		operation: WriteOperation,
		args: string[],
		onStderrLine?: (line: string) => void,
	): Promise<GitRunOutput> {
		const options = { cwd: repo.path, timeoutMs: WRITE_TIMEOUTS[operation], readOnly: false };
		const output = onStderrLine
			? await runner.runStreaming(args, options, onStderrLine)
			: await runner.run(args, options);
		await this.recordWrite(repo, operation, args, output.exitCode === 0 && !output.timedOut);
		return output;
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

		const output = await this.runWrite(repo, runner, "fetch", fetchArgs(), onLine);
		if (output.timedOut) {
			return fail(
				"timeout",
				`Fetching ${repo.path} timed out after ${WRITE_TIMEOUTS.fetch / 1000} s.`,
			);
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
		return this.withWrite(id, async (repo, runner) => {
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

			const output = await this.runWrite(repo, runner, "switch", switchArgs(target));
			if (output.timedOut) {
				return fail(
					"timeout",
					`Switching branches timed out after ${WRITE_TIMEOUTS.switch / 1000} s for ${repo.path}.`,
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
		});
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

	async stageFile(id: RepoId, path: string): Promise<Result<void>> {
		return this.withWrite(id, async (repo, runner) => {
			const invalidPath = writePathFailure(path);
			if (invalidPath) return invalidPath;

			const status = await this.getStatus(id);
			if (!status.ok) return status;
			const entry = status.value.files.find((file) => file.path === path);
			if (!entry) {
				return fail(
					"invalid_path",
					`"${path}" is not a changed file in ${repo.path}. Refresh the repository and try again.`,
				);
			}
			if (entry.kind === "conflicted") return conflictFailure(entry.path);

			const args = stageArgs(entry.path);
			const output = await this.runWrite(repo, runner, "stage", args);
			if (output.timedOut) {
				return fail(
					"timeout",
					`Staging ${entry.path} timed out after ${WRITE_TIMEOUTS.stage / 1000} s.`,
				);
			}
			if (output.exitCode !== 0) {
				return {
					ok: false,
					error: writeFailure(output.stdout, output.stderr, repo.path, "stage_failed"),
				};
			}
			return { ok: true, value: undefined };
		});
	}

	async stageAll(id: RepoId): Promise<Result<void>> {
		return this.withWrite(id, async (repo, runner) => {
			const status = await this.getStatus(id);
			if (!status.ok) return status;
			const conflicted = status.value.files.find((file) => file.kind === "conflicted");
			if (conflicted) return conflictFailure(conflicted.path);

			const output = await this.runWrite(repo, runner, "stage", stageAllArgs());
			if (output.timedOut) {
				return fail(
					"timeout",
					`Staging all files timed out after ${WRITE_TIMEOUTS.stage / 1000} s.`,
				);
			}
			if (output.exitCode !== 0) {
				return {
					ok: false,
					error: writeFailure(output.stdout, output.stderr, repo.path, "stage_failed"),
				};
			}
			return { ok: true, value: undefined };
		});
	}

	async unstageFile(id: RepoId, path: string): Promise<Result<void>> {
		return this.withWrite(id, async (repo, runner) => {
			const invalidPath = writePathFailure(path);
			if (invalidPath) return invalidPath;

			const status = await this.getStatus(id);
			if (!status.ok) return status;
			const entry = status.value.files.find((file) => file.path === path);
			if (!entry) {
				return fail(
					"invalid_path",
					`"${path}" is not a changed file in ${repo.path}. Refresh the repository and try again.`,
				);
			}
			if (entry.kind === "conflicted") return conflictFailure(entry.path);
			if (entry.kind === "untracked") {
				return fail("invalid_path", "Untracked files have nothing to unstage.");
			}
			if (entry.indexStatus === ".") {
				return fail("stage_failed", "That file has nothing staged.");
			}

			const args = unstageArgs(entry.path);
			const output = await this.runWrite(repo, runner, "unstage", args);
			if (output.timedOut) {
				return fail(
					"timeout",
					`Unstaging ${entry.path} timed out after ${WRITE_TIMEOUTS.unstage / 1000} s.`,
				);
			}
			if (output.exitCode !== 0) {
				return {
					ok: false,
					error: writeFailure(output.stdout, output.stderr, repo.path, "stage_failed"),
				};
			}
			return { ok: true, value: undefined };
		});
	}

	async commitStaged(id: RepoId, message: string): Promise<Result<CommitResult>> {
		return this.withWrite(id, async (repo, runner) => {
			const invalidMessage = commitMessageFailure(message);
			if (invalidMessage) return invalidMessage;

			const readOptions = { cwd: repo.path, timeoutMs: READ_TIMEOUT_MS, readOnly: true };
			const name = await runner.run(["config", "--get", "user.name"], readOptions);
			const email = await runner.run(["config", "--get", "user.email"], readOptions);
			const hasName = !name.timedOut && name.exitCode === 0 && name.stdout.trim().length > 0;
			const hasEmail = !email.timedOut && email.exitCode === 0 && email.stdout.trim().length > 0;
			if (!hasName || !hasEmail) {
				return fail(
					"missing_identity",
					'Git needs your name and email before it can commit. Set them in a terminal:\n  git config --global user.name "Your Name"\n  git config --global user.email "you@example.com"',
				);
			}

			const status = await this.getStatus(id);
			if (!status.ok) return status;
			if (status.value.changes.staged === 0) {
				return fail("nothing_staged", "Nothing is staged to commit. Stage a file first.");
			}

			const args = commitArgs(message.trim());
			const output = await this.runWrite(repo, runner, "commit", args);
			if (output.timedOut) {
				return fail("timeout", `Committing timed out after ${WRITE_TIMEOUTS.commit / 1000} s.`);
			}
			if (output.exitCode !== 0) {
				return {
					ok: false,
					error: writeFailure(output.stdout, output.stderr, repo.path, "commit_failed"),
				};
			}

			const head = await runner.run(["rev-parse", "HEAD"], readOptions);
			const hash = firstLine(head.stdout);
			if (head.timedOut || head.exitCode !== 0 || !/^[0-9a-f]{40}$/.test(hash)) {
				return fail("commit_failed", "The commit was created, but Git did not return its hash.");
			}
			return { ok: true, value: { hash, shortHash: hash.slice(0, 7) } };
		});
	}

	async pullRepo(id: RepoId): Promise<Result<void>> {
		return this.withWrite(id, async (repo, runner) => {
			const status = await this.getStatus(id);
			if (!status.ok) return status;
			if (status.value.detached) {
				return fail(
					"pull_failed",
					"Cannot pull: HEAD is detached. Check out a branch in your terminal first.",
				);
			}
			const upstream = status.value.upstream;
			if (upstream === null) {
				return fail("no_upstream", "This branch has no upstream to pull from.");
			}
			const tracked = trackedChangeCount(status.value.changes);
			if (tracked > 0) {
				return fail(
					"dirty_tree",
					`Cannot pull: ${tracked} file(s) have uncommitted tracked changes in ${repo.path}. Commit or stash them in your terminal first.`,
				);
			}

			const args = pullArgs();
			const output = await this.runWrite(repo, runner, "pull", args);
			if (output.timedOut) {
				return fail("timeout", `Pulling timed out after ${WRITE_TIMEOUTS.pull / 1000} s.`);
			}
			if (output.exitCode !== 0) {
				return {
					ok: false,
					error: writeFailure(output.stdout, output.stderr, repo.path, "pull_failed", true),
				};
			}
			return { ok: true, value: undefined };
		});
	}

	async pushRepo(id: RepoId): Promise<Result<void>> {
		return this.withWrite(id, async (repo, runner) => {
			const status = await this.getStatus(id);
			if (!status.ok) return status;
			if (status.value.detached) {
				return fail(
					"push_failed",
					"Cannot push: HEAD is detached. Check out a branch in your terminal first.",
				);
			}
			const upstream = status.value.upstream;
			if (upstream === null) {
				return fail("no_upstream", "This branch has no upstream to push to.");
			}
			const behind = status.value.behind ?? 0;
			if (behind > 0) {
				return fail(
					"behind_upstream",
					`Pull first: your branch is ${behind} commit(s) behind ${upstream}.`,
				);
			}

			const args = pushArgs();
			const output = await this.runWrite(repo, runner, "push", args);
			if (output.timedOut) {
				return fail("timeout", `Pushing timed out after ${WRITE_TIMEOUTS.push / 1000} s.`);
			}
			if (output.exitCode !== 0) {
				return {
					ok: false,
					error: writeFailure(output.stdout, output.stderr, repo.path, "push_failed", true),
				};
			}
			return { ok: true, value: undefined };
		});
	}

	async stashPush(id: RepoId, message: string): Promise<Result<StashResult>> {
		return this.withWrite(id, async (repo, runner) => {
			if (typeof message !== "string" || message.includes("\0")) {
				return fail("stash_failed", "The stash message is not valid.");
			}

			const status = await this.getStatus(id);
			if (!status.ok) return status;
			if (trackedChangeCount(status.value.changes) === 0) {
				return fail(
					"nothing_to_stash",
					"No tracked changes to stash. Untracked files are left alone.",
				);
			}

			const args = stashPushArgs(message);
			const output = await this.runWrite(repo, runner, "stash", args);
			if (output.timedOut) {
				return fail("timeout", `Stashing timed out after ${WRITE_TIMEOUTS.stash / 1000} s.`);
			}
			if (output.exitCode !== 0) {
				return {
					ok: false,
					error: writeFailure(output.stdout, output.stderr, repo.path, "stash_failed"),
				};
			}
			return {
				ok: true,
				value: { message: firstLine(output.stdout) || "Changes stashed." },
			};
		});
	}

	async updateSubmodules(id: RepoId): Promise<Result<void>> {
		return this.withWrite(id, async (repo, runner) => {
			const submodules = await this.getSubmodules(id);
			if (!submodules.ok) return submodules;
			const entries = submodules.value;
			if (entries.length === 0) {
				return fail("submodule_failed", "This repository has no submodules.");
			}

			const dirty = entries.find((entry) => entry.modified || entry.untracked);
			if (dirty) {
				return fail(
					"dirty_tree",
					`Cannot update submodules: ${dirty.path} has uncommitted changes. Commit or stash changes inside ${dirty.path} first.`,
				);
			}
			if (!entries.some((entry) => !entry.initialized || entry.outOfSync)) {
				return { ok: true, value: undefined };
			}

			const args = submoduleUpdateArgs();
			const output = await this.runWrite(repo, runner, "update-submodules", args);
			if (output.timedOut) {
				return fail(
					"timeout",
					`Updating submodules timed out after ${WRITE_TIMEOUTS["update-submodules"] / 1000} s.`,
				);
			}
			if (output.exitCode !== 0) {
				return {
					ok: false,
					error: writeFailure(output.stdout, output.stderr, repo.path, "submodule_failed", true),
				};
			}
			return { ok: true, value: undefined };
		});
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
