import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { mkdir, realpath, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { MAX_DIFF_BYTES, findGit } from "../../src/bun/git";
import { GRAPH_PAGE_SIZE } from "../../src/bun/commits";
import { GitnocularsService } from "../../src/bun/service";
import { RepoStore } from "../../src/bun/store";
import { normalizeTopLevel } from "../../src/shared/paths";
import type { AuditEntry } from "../../src/bun/audit";
import type { FetchDone, FetchProgress, SubmoduleEntry } from "../../src/shared/types";
import { git, makeTempDir, removeDir, writeFile } from "../helpers/temp";

let root: string;
let auditFile: string;

beforeEach(async () => {
	root = await makeTempDir("service");
	auditFile = join(root, "state", "operations.log");
});

afterEach(async () => {
	await removeDir(root);
});

async function makeService(): Promise<GitnocularsService> {
	const info = await findGit();
	if (!info) throw new Error("git is required for integration tests");
	return new GitnocularsService({
		gitPath: info.path,
		store: new RepoStore(join(root, "state", "repos.json")),
		auditFile,
	});
}

async function createRepo(name = "repo"): Promise<string> {
	const repo = join(root, name);
	await mkdir(repo, { recursive: true });
	await git(repo, ["init", "-q", "-b", "main"]);
	await writeFile(join(repo, "readme.txt"), "hello\n");
	await git(repo, ["add", "readme.txt"]);
	await git(repo, ["commit", "-qm", "initial"]);
	return repo;
}

async function attachRemote(repo: string): Promise<string> {
	const remote = join(root, `${basename(repo)}-remote.git`);
	await git(root, ["init", "-q", "--bare", remote]);
	await git(repo, ["remote", "add", "origin", remote]);
	await git(repo, ["push", "-q", "-u", "origin", "main"]);
	return remote;
}

async function addRepo(service: GitnocularsService, path: string): Promise<string> {
	const added = await service.addRepo(path);
	if (!added.ok) throw new Error(`addRepo failed: ${added.error.message}`);
	return added.value.id;
}

function recordFetchEvents(service: GitnocularsService): {
	progress: FetchProgress[];
	done: FetchDone[];
} {
	const events = { progress: [] as FetchProgress[], done: [] as FetchDone[] };
	service.setFetchNotifier({
		progress: (event) => events.progress.push(event),
		done: (event) => events.done.push(event),
	});
	return events;
}

describe("addRepo", () => {
	test("rejects a folder that is not a git work tree", async () => {
		const plain = join(root, "plain");
		await mkdir(plain);
		const service = await makeService();

		const result = await service.addRepo(plain);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("not_a_repo");
	});

	test("rejects a path that does not exist", async () => {
		const service = await makeService();
		const result = await service.addRepo(join(root, "missing"));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("invalid_path");
	});

	test("rejects a relative path", async () => {
		const service = await makeService();
		const result = await service.addRepo("repo");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("invalid_path");
	});

	test("stores the work tree root when given a subdirectory", async () => {
		const repo = await createRepo();
		const nested = join(repo, "sub", "dir");
		await mkdir(nested, { recursive: true });
		const service = await makeService();

		const added = await service.addRepo(nested);

		expect(added.ok).toBe(true);
		if (!added.ok) return;
		expect(added.value.path).toBe(normalizeTopLevel(await realpath(repo)));
		expect(added.value.name).toBe("repo");
	});

	test("rejects a duplicate repository", async () => {
		const repo = await createRepo();
		const service = await makeService();
		await addRepo(service, repo);

		const duplicate = await service.addRepo(repo);

		expect(duplicate.ok).toBe(false);
		if (duplicate.ok) return;
		expect(duplicate.error.code).toBe("duplicate");
	});

	test("reports git as missing when it cannot be resolved", async () => {
		const repo = await createRepo();
		const service = new GitnocularsService({
			gitPath: null,
			store: new RepoStore(join(root, "state", "repos.json")),
		});

		const added = await service.addRepo(repo);

		expect(added.ok).toBe(false);
		if (added.ok) return;
		expect(added.error.code).toBe("git_not_found");
	});
});

describe("listRepos and removeRepo", () => {
	test("lists added repositories and removes without touching disk", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const listed = await service.listRepos();
		expect(listed.ok).toBe(true);
		if (!listed.ok) return;
		expect(listed.value).toEqual([
			{ id, name: "repo", path: normalizeTopLevel(await realpath(repo)), favourite: false },
		]);

		const removed = await service.removeRepo(id);
		expect(removed.ok).toBe(true);
		expect(existsSync(repo)).toBe(true);

		const after = await service.listRepos();
		if (!after.ok) return;
		expect(after.value).toEqual([]);
	});

	test("marks a repository as favourite", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const marked = await service.setFavourite(id, true);
		expect(marked.ok).toBe(true);
		if (!marked.ok) return;
		expect(marked.value.favourite).toBe(true);

		const listed = await service.listRepos();
		expect(listed.ok && listed.value[0]?.favourite).toBe(true);
	});

	test("reports an unknown repository id", async () => {
		const service = await makeService();
		const result = await service.getStatus("does-not-exist");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("unknown_repo");
	});

	test("lists stored repos when git is unavailable", async () => {
		const repo = await createRepo();
		const store = new RepoStore(join(root, "state", "repos.json"));
		await store.add(repo);
		const service = new GitnocularsService({ gitPath: null, store });

		const listed = await service.listRepos();

		expect(listed.ok).toBe(true);
		if (!listed.ok) return;
		expect(listed.value).toHaveLength(1);
	});
});

describe("getStatus", () => {
	test("shows a clean branch with an upstream and a fetch time", async () => {
		const repo = await createRepo();
		await attachRemote(repo);
		await git(repo, ["fetch", "-q", "origin"]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getStatus(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value).toMatchObject({
			branch: "main",
			detached: false,
			upstream: "origin/main",
			ahead: 0,
			behind: 0,
			changes: { staged: 0, modified: 0, untracked: 0, conflicted: 0, submodules: 0, total: 0 },
			files: [],
		});
		expect(result.value.lastFetch).toBeGreaterThan(0);
	});

	test("counts modified, staged, and untracked files", async () => {
		const repo = await createRepo();
		await writeFile(join(repo, "staged.txt"), "new\n");
		await git(repo, ["add", "staged.txt"]);
		await writeFile(join(repo, "readme.txt"), "changed\n");
		await writeFile(join(repo, "untracked.txt"), "loose\n");
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getStatus(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.changes).toEqual({
			staged: 1,
			modified: 1,
			untracked: 1,
			conflicted: 0,
			submodules: 0,
			total: 3,
		});
		expect(result.value.files.map((file) => file.path).sort()).toEqual([
			"readme.txt",
			"staged.txt",
			"untracked.txt",
		]);
	});

	test("marks a branch without upstream instead of showing 0/0", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getStatus(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.upstream).toBeNull();
		expect(result.value.ahead).toBeNull();
		expect(result.value.behind).toBeNull();
		expect(result.value.lastFetch).toBeNull();
	});

	test("reports ahead, behind, and diverged counts", async () => {
		const repo = await createRepo();
		const remote = await attachRemote(repo);
		const other = join(root, "other");
		await git(root, ["clone", "-q", "-b", "main", remote, other]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		await writeFile(join(other, "remote.txt"), "remote\n");
		await git(other, ["add", "."]);
		await git(other, ["commit", "-qm", "remote change"]);
		await git(other, ["push", "-q", "origin", "main"]);

		await git(repo, ["fetch", "-q", "origin"]);
		const behind = await service.getStatus(id);
		expect(behind.ok).toBe(true);
		if (behind.ok) expect([behind.value.ahead, behind.value.behind]).toEqual([0, 1]);

		await writeFile(join(repo, "local.txt"), "local\n");
		await git(repo, ["add", "."]);
		await git(repo, ["commit", "-qm", "local change"]);
		const diverged = await service.getStatus(id);
		expect(diverged.ok).toBe(true);
		if (diverged.ok) expect([diverged.value.ahead, diverged.value.behind]).toEqual([1, 1]);
	});

	test("shows a detached HEAD with the commit and no branch", async () => {
		const repo = await createRepo();
		await git(repo, ["checkout", "-q", "--detach"]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getStatus(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.detached).toBe(true);
		expect(result.value.branch).toBeNull();
		expect(result.value.head).toMatch(/^[0-9a-f]{40}$/);
	});

	test("reports a moved or deleted repository as missing", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);
		await rm(repo, { recursive: true, force: true });

		const result = await service.getStatus(id);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("path_missing");
	});

	test("reports a folder whose .git was removed as not a repository", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);
		await rm(join(repo, ".git"), { recursive: true, force: true });

		const result = await service.getStatus(id);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("not_a_repo");
	});

	test("works for a linked worktree and reads its fetch time", async () => {
		const repo = await createRepo();
		await attachRemote(repo);
		const worktree = join(root, "worktree");
		await git(repo, ["worktree", "add", "-q", worktree, "-b", "side"]);
		await git(worktree, ["fetch", "-q", "origin"]);
		const service = await makeService();
		const id = await addRepo(service, worktree);

		const result = await service.getStatus(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.branch).toBe("side");
		expect(result.value.lastFetch).toBeGreaterThan(0);
	});
});

describe("getSubmodules", () => {
	const SUBMODULE_PATH = "libs/my module";

	async function submoduleRepo(): Promise<{
		repo: string;
		pinned: string;
		service: GitnocularsService;
		id: string;
	}> {
		const remote = join(root, "sub-remote.git");
		await git(root, ["init", "-q", "--bare", remote]);
		await git(remote, ["symbolic-ref", "HEAD", "refs/heads/main"]);

		const source = join(root, "sub-source");
		await mkdir(source, { recursive: true });
		await git(source, ["init", "-q", "-b", "main"]);
		await writeFile(join(source, "sub.txt"), "sub\n");
		await git(source, ["add", "sub.txt"]);
		await git(source, ["commit", "-qm", "sub initial"]);
		const pinned = (await git(source, ["rev-parse", "HEAD"])).trim();
		await git(source, ["remote", "add", "origin", remote]);
		await git(source, ["push", "-q", "origin", "main"]);

		const repo = await createRepo();
		const allow = ["-c", "protocol.file.allow=always", "submodule", "add", "-q"];
		await git(repo, [...allow, remote, "aaa/early"]);
		await git(repo, [...allow, remote, SUBMODULE_PATH]);
		await git(repo, ["add", ".gitmodules", "aaa/early", SUBMODULE_PATH]);
		await git(repo, ["commit", "-qm", "add submodules"]);
		const service = await makeService();
		const id = await addRepo(service, repo);
		return { repo, pinned, service, id };
	}

	function entryAt(entries: SubmoduleEntry[], path: string): SubmoduleEntry {
		const entry = entries.find((candidate) => candidate.path === path);
		if (!entry) throw new Error(`missing submodule entry for ${path}`);
		return entry;
	}

	async function entriesFor(service: GitnocularsService, id: string): Promise<SubmoduleEntry[]> {
		const result = await service.getSubmodules(id);
		expect(result.ok).toBe(true);
		if (!result.ok) return [];
		return result.value;
	}

	test("returns no entries for a repository without submodules", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getSubmodules(id);

		expect(result).toEqual({ ok: true, value: [] });
	});

	test("lists initialized submodules sorted by path with pinned commits", async () => {
		const { repo, pinned, service, id } = await submoduleRepo();

		const entries = await entriesFor(service, id);

		expect(entries.map((entry) => entry.path)).toEqual(["aaa/early", SUBMODULE_PATH]);
		const entry = entryAt(entries, SUBMODULE_PATH);
		expect(entry).toMatchObject({
			commit: pinned,
			initialized: true,
			outOfSync: false,
			modified: false,
			untracked: false,
		});
		const repoPath = normalizeTopLevel(await realpath(repo));
		expect(entry.absolutePath).toBe(join(repoPath, "libs", "my module"));
	});

	test("flags a dirty tracked file inside a submodule", async () => {
		const { repo, service, id } = await submoduleRepo();
		await writeFile(join(repo, SUBMODULE_PATH, "sub.txt"), "dirty\n");

		const entry = entryAt(await entriesFor(service, id), SUBMODULE_PATH);

		expect(entry).toMatchObject({ modified: true, untracked: false, outOfSync: false });
	});

	test("flags an untracked file inside a submodule", async () => {
		const { repo, service, id } = await submoduleRepo();
		await writeFile(join(repo, SUBMODULE_PATH, "loose.txt"), "loose\n");

		const entry = entryAt(await entriesFor(service, id), SUBMODULE_PATH);

		expect(entry).toMatchObject({ modified: false, untracked: true, outOfSync: false });
	});

	test("flags an out-of-sync submodule but keeps the pinned index commit", async () => {
		const { repo, pinned, service, id } = await submoduleRepo();
		const submodule = join(repo, SUBMODULE_PATH);
		await git(submodule, ["switch", "-q", "-c", "moved"]);
		await writeFile(join(submodule, "moved.txt"), "moved\n");
		await git(submodule, ["add", "moved.txt"]);
		await git(submodule, ["commit", "-qm", "moved"]);

		const entry = entryAt(await entriesFor(service, id), SUBMODULE_PATH);

		expect(entry).toMatchObject({ commit: pinned, initialized: true, outOfSync: true });
	});

	test("reports a deinitialized submodule without porcelain flags", async () => {
		const { repo, pinned, service, id } = await submoduleRepo();
		await git(repo, [
			"-c",
			"protocol.file.allow=always",
			"submodule",
			"deinit",
			"-f",
			SUBMODULE_PATH,
		]);

		const entry = entryAt(await entriesFor(service, id), SUBMODULE_PATH);

		expect(entry).toMatchObject({
			commit: pinned,
			initialized: false,
			outOfSync: false,
			modified: false,
			untracked: false,
		});
	});
});

describe("fetchRepo and fetchAll", () => {
	test("fetching updates the fetch time and behind count", async () => {
		const repo = await createRepo();
		const remote = await attachRemote(repo);
		const other = join(root, "other");
		await git(root, ["clone", "-q", "-b", "main", remote, other]);
		await writeFile(join(other, "remote.txt"), "remote\n");
		await git(other, ["add", "."]);
		await git(other, ["commit", "-qm", "remote change"]);
		await git(other, ["push", "-q", "origin", "main"]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		const fetched = await service.fetchRepo(id);
		expect(fetched.ok).toBe(true);

		const status = await service.getStatus(id);
		expect(status.ok).toBe(true);
		if (!status.ok) return;
		expect(status.value.lastFetch).toBeGreaterThan(0);
		expect(status.value.behind).toBe(1);
	});

	test("reports a failing remote without hanging", async () => {
		const repo = await createRepo();
		await git(repo, ["remote", "add", "origin", join(root, "no-such-remote.git")]);
		const service = await makeService();
		const events = recordFetchEvents(service);
		const id = await addRepo(service, repo);

		const result = await service.fetchRepo(id);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("fetch_failed");
		expect(result.error.message.startsWith("Fetch failed:")).toBe(true);
		expect(events.done).toEqual([{ id, ok: false }]);
	});

	test("streams progress and one done for a successful fetch", async () => {
		const repo = await createRepo();
		const remote = await attachRemote(repo);
		const other = join(root, "other");
		await git(root, ["clone", "-q", "-b", "main", remote, other]);
		for (let index = 0; index < 120; index += 1) {
			const name = `bulk-${index}.txt`;
			await writeFile(join(other, name), `${name} `.repeat(1500));
		}
		await git(other, ["add", "."]);
		await git(other, ["commit", "-qm", "bulk"]);
		await git(other, ["push", "-q", "origin", "main"]);

		const service = await makeService();
		const events = recordFetchEvents(service);
		const id = await addRepo(service, repo);

		const result = await service.fetchRepo(id);

		expect(result).toEqual({ ok: true, value: undefined });
		expect(events.done).toEqual([{ id, ok: true }]);
		expect(events.progress.length).toBeGreaterThan(0);
		expect(events.progress.every((event) => event.id === id)).toBe(true);
		expect(events.progress.some((event) => event.phase === "Receiving objects")).toBe(true);
	});

	test("serializes concurrent fetches on the same repository", async () => {
		if (process.platform === "win32") return;
		const info = await findGit();
		if (!info) throw new Error("git is required for integration tests");
		const repo = await createRepo();
		await attachRemote(repo);
		const log = join(root, "fetch-order.log");
		const script = join(root, "gated-git.sh");
		writeFileSync(
			script,
			`#!/bin/sh
case " $* " in
	*" fetch "*)
		printf 'start\\n' >> '${log}'
		sleep 0.3
		printf 'end\\n' >> '${log}'
		;;
esac
exec '${info.path}' "$@"
`,
		);
		chmodSync(script, 0o755);
		const service = new GitnocularsService({
			gitPath: script,
			store: new RepoStore(join(root, "state", "repos.json")),
		});
		const id = await addRepo(service, repo);

		const results = await Promise.all([service.fetchRepo(id), service.fetchRepo(id)]);

		expect(results.every((result) => result.ok)).toBe(true);
		const order = (await Bun.file(log).text()).trim().split("\n");
		expect(order).toEqual(["start", "end", "start", "end"]);
	});

	test("fetch-all completes healthy repos and flags the broken one", async () => {
		const service = await makeService();
		const healthy: string[] = [];
		for (const name of ["one", "two", "three"]) {
			const repo = await createRepo(name);
			await attachRemote(repo);
			healthy.push(await addRepo(service, repo));
		}
		const broken = await createRepo("broken");
		await git(broken, ["remote", "add", "origin", join(root, "gone.git")]);
		const brokenId = await addRepo(service, broken);

		const results = await service.fetchAll();

		expect(results.results).toHaveLength(4);
		expect(results.results.filter((outcome) => outcome.ok).map((outcome) => outcome.id)).toEqual(
			healthy,
		);
		const failed = results.results.find((outcome) => !outcome.ok);
		expect(failed?.id).toBe(brokenId);
		expect(failed?.error?.code).toBe("fetch_failed");
	});
});

describe("switchBranch and fetchRepo audit", () => {
	test("records a switch and a fetch in the audit log", async () => {
		const repo = await createRepo();
		await attachRemote(repo);
		await git(repo, ["branch", "other"]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		expect((await service.switchBranch(id, "other")).ok).toBe(true);
		expect((await service.fetchRepo(id)).ok).toBe(true);

		const lines = (await Bun.file(auditFile).text()).trim().split("\n");
		const entries = lines.map((line) => JSON.parse(line) as AuditEntry);
		expect(entries.map((entry) => [entry.operation, entry.ok])).toEqual([
			["switch", true],
			["fetch", true],
		]);
	});

	test("serializes a switch behind a running write on the same repository", async () => {
		const repo = await createRepo();
		await git(repo, ["branch", "other"]);
		const service = await makeService();
		const id = await addRepo(service, repo);
		await writeFile(join(repo, "wip.txt"), "wip\n");

		const [staged, switched] = await Promise.all([
			service.stageFile(id, "wip.txt"),
			service.switchBranch(id, "other"),
		]);

		expect(staged.ok).toBe(true);
		expect(switched.ok).toBe(false);
		if (switched.ok) return;
		expect(switched.error.code).toBe("dirty_tree");
	});
});

describe("listBranches and switchBranch", () => {
	async function repoWithRemoteBranch() {
		const repo = await createRepo();
		const remote = await attachRemote(repo);
		const other = join(root, "other");
		await git(root, ["clone", "-q", "-b", "main", remote, other]);
		await git(other, ["checkout", "-q", "-b", "feature"]);
		await writeFile(join(other, "feature.txt"), "feature\n");
		await git(other, ["add", "."]);
		await git(other, ["commit", "-qm", "feature"]);
		await git(other, ["push", "-q", "origin", "feature"]);
		await git(repo, ["fetch", "-q", "origin"]);
		const service = await makeService();
		const id = await addRepo(service, repo);
		return { service, id, repo };
	}

	test("lists local branches plus remote-only branches", async () => {
		const { service, id } = await repoWithRemoteBranch();

		const result = await service.listBranches(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const names = result.value.map((branch) => branch.name).sort();
		expect(names).toEqual(["main", "origin/feature"]);
		expect(result.value.find((branch) => branch.current)?.name).toBe("main");
		expect(result.value.find((branch) => branch.name === "origin/feature")?.kind).toBe("remote");
	});

	test("switches to a local branch on a clean tree", async () => {
		const { service, id } = await repoWithRemoteBranch();
		await git(join(root, "repo"), ["branch", "other"]);

		const switched = await service.switchBranch(id, "other");
		expect(switched.ok).toBe(true);

		const status = await service.getStatus(id);
		if (status.ok) expect(status.value.branch).toBe("other");
	});

	test("refuses to switch when tracked changes exist and changes nothing", async () => {
		const { service, id, repo } = await repoWithRemoteBranch();
		await git(repo, ["branch", "other"]);
		await writeFile(join(repo, "readme.txt"), "dirty\n");

		const switched = await service.switchBranch(id, "other");

		expect(switched.ok).toBe(false);
		if (switched.ok) return;
		expect(switched.error.code).toBe("dirty_tree");
		const status = await service.getStatus(id);
		if (status.ok) expect(status.value.branch).toBe("main");
	});

	test("allows a switch when only untracked files exist", async () => {
		const { service, id, repo } = await repoWithRemoteBranch();
		await git(repo, ["branch", "other"]);
		await writeFile(join(repo, "loose.txt"), "loose\n");

		const switched = await service.switchBranch(id, "other");

		expect(switched.ok).toBe(true);
		const status = await service.getStatus(id);
		if (status.ok) expect(status.value.branch).toBe("other");
	});

	test("creates a tracking branch from a remote-only branch", async () => {
		const { service, id } = await repoWithRemoteBranch();

		const switched = await service.switchBranch(id, "origin/feature");

		expect(switched.ok).toBe(true);
		const status = await service.getStatus(id);
		expect(status.ok).toBe(true);
		if (!status.ok) return;
		expect(status.value.branch).toBe("feature");
		expect(status.value.upstream).toBe("origin/feature");
	});

	test("rejects a branch that was not listed", async () => {
		const { service, id } = await repoWithRemoteBranch();
		const before = await service.getStatus(id);

		const switched = await service.switchBranch(id, "--orphan");

		expect(switched.ok).toBe(false);
		if (switched.ok) return;
		expect(switched.error.code).toBe("unknown_branch");
		const after = await service.getStatus(id);
		if (before.ok && after.ok) expect(after.value.branch).toBe(before.value.branch);
	});
});

describe("getCommitGraph", () => {
	async function repoWithMerge() {
		const repo = await createRepo();
		await git(repo, ["switch", "-q", "-c", "side"]);
		await writeFile(join(repo, "side.txt"), "side\n");
		await git(repo, ["add", "."]);
		await git(repo, ["commit", "-qm", "side work"]);
		await git(repo, ["switch", "-q", "main"]);
		await writeFile(join(repo, "main.txt"), "main\n");
		await git(repo, ["add", "."]);
		await git(repo, ["commit", "-qm", "main work"]);
		await git(repo, ["merge", "-q", "--no-ff", "-m", "merge side", "side"]);
		const service = await makeService();
		const id = await addRepo(service, repo);
		return { service, id };
	}

	test("shows a merge commit with two parents", async () => {
		const { service, id } = await repoWithMerge();

		const result = await service.getCommitGraph(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const merge = result.value.commits.find((commit) => commit.subject === "merge side");
		expect(merge?.parents).toHaveLength(2);
	});

	test("excludes an unmerged branch unless all is requested", async () => {
		const repo = await createRepo();
		await git(repo, ["switch", "-q", "-c", "side"]);
		await writeFile(join(repo, "side.txt"), "side\n");
		await git(repo, ["add", "."]);
		await git(repo, ["commit", "-qm", "side work"]);
		await git(repo, ["switch", "-q", "main"]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		const current = await service.getCommitGraph(id, 0, false);
		const all = await service.getCommitGraph(id, 0, true);

		expect(current.ok).toBe(true);
		if (!current.ok) return;
		expect(current.value.commits.map((commit) => commit.subject)).toEqual(["initial"]);

		expect(all.ok).toBe(true);
		if (!all.ok) return;
		expect(all.value.commits.map((commit) => commit.subject)).toContain("side work");
	});

	test("pages history without duplicates", async () => {
		const repo = await createRepo();
		for (let index = 1; index <= GRAPH_PAGE_SIZE; index += 1) {
			await git(repo, ["commit", "-q", "--allow-empty", "-m", `commit ${index}`]);
		}
		const service = await makeService();
		const id = await addRepo(service, repo);

		const first = await service.getCommitGraph(id);
		const second = await service.getCommitGraph(id, GRAPH_PAGE_SIZE);

		expect(first.ok).toBe(true);
		if (!first.ok) return;
		expect(first.value.commits).toHaveLength(GRAPH_PAGE_SIZE);
		expect(first.value.hasMore).toBe(true);

		expect(second.ok).toBe(true);
		if (!second.ok) return;
		expect(second.value.commits).toHaveLength(1);
		expect(second.value.commits[0]?.subject).toBe("initial");
		expect(second.value.hasMore).toBe(false);

		const firstHashes = new Set(first.value.commits.map((commit) => commit.hash));
		expect(second.value.commits.some((commit) => firstHashes.has(commit.hash))).toBe(false);
	});

	test("shows a tag and HEAD decoration in refs", async () => {
		const repo = await createRepo();
		await git(repo, ["tag", "v1"]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getCommitGraph(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const refs = result.value.commits[0]?.refs ?? [];
		expect(refs).toContain("HEAD -> main");
		expect(refs).toContain("tag: v1");
	});

	test("returns an empty page for a repository without commits", async () => {
		const repo = join(root, "empty");
		await mkdir(repo, { recursive: true });
		await git(repo, ["init", "-q", "-b", "main"]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getCommitGraph(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value).toEqual({ commits: [], hasMore: false });
	});
});

describe("getCommitDiff", () => {
	test("shows the patch of a commit", async () => {
		const repo = await createRepo();
		const hash = (await git(repo, ["rev-parse", "HEAD"])).trim();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getCommitDiff(id, hash);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.patch).toContain("readme.txt");
		expect(result.value.patch).toContain("+hello");
		expect(result.value.truncated).toBe(false);
	});

	test("refuses a value that is not a commit hash", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getCommitDiff(id, "nope");

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("invalid_commit");
	});

	test("refuses a well-formed hash that does not exist", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getCommitDiff(id, "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef");

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("diff_failed");
	});

	test("flags an oversized commit diff as truncated", async () => {
		const repo = await createRepo();
		const giant = Array.from({ length: 30_000 }, (_, index) => `line ${index} ${"x".repeat(80)}`);
		await writeFile(join(repo, "giant.txt"), giant.join("\n"));
		await git(repo, ["add", "giant.txt"]);
		await git(repo, ["commit", "-qm", "giant"]);
		const hash = (await git(repo, ["rev-parse", "HEAD"])).trim();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getCommitDiff(id, hash);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.truncated).toBe(true);
		expect(Buffer.byteLength(result.value.patch, "utf8")).toBeLessThanOrEqual(MAX_DIFF_BYTES);
	});
});

describe("getCommitUrl", () => {
	test("returns the origin's commit URL", async () => {
		const repo = await createRepo();
		const hash = (await git(repo, ["rev-parse", "HEAD"])).trim();
		await git(repo, ["remote", "add", "origin", "https://github.com/owner/repo.git"]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getCommitUrl(id, hash);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value).toBe(`https://github.com/owner/repo/commit/${hash}`);
	});

	test("explains when no web remote is configured", async () => {
		const repo = await createRepo();
		const hash = (await git(repo, ["rev-parse", "HEAD"])).trim();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getCommitUrl(id, hash);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("no_web_remote");
	});

	test("rejects a value that is not a commit hash", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getCommitUrl(id, "not-a-hash");

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("invalid_commit");
	});
});

describe("getRemoteUrl", () => {
	test("returns the origin's web URL", async () => {
		const repo = await createRepo();
		await git(repo, ["remote", "add", "origin", "git@gitlab.com:group/repo.git"]);
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getRemoteUrl(id);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value).toBe("https://gitlab.com/group/repo");
	});

	test("explains when no web remote is configured", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getRemoteUrl(id);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("no_web_remote");
	});
});

describe("getDiff", () => {
	async function serviceWithRepo() {
		const repo = await createRepo();
		const remote = await attachRemote(repo);
		await git(repo, ["fetch", "-q", "origin"]);
		const service = await makeService();
		const id = await addRepo(service, repo);
		return { service, id, repo, remote };
	}

	test("shows working tree changes", async () => {
		const { service, id, repo } = await serviceWithRepo();
		await writeFile(join(repo, "readme.txt"), "hello\nworld\n");

		const result = await service.getDiff(id, "working");

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.patch).toContain("+world");
		expect(result.value.truncated).toBe(false);
	});

	test("shows staged changes separately from working changes", async () => {
		const { service, id, repo } = await serviceWithRepo();
		await writeFile(join(repo, "staged.txt"), "staged\n");
		await git(repo, ["add", "staged.txt"]);

		const staged = await service.getDiff(id, "staged");
		const working = await service.getDiff(id, "working");

		expect(staged.ok && staged.value.patch.includes("+staged")).toBe(true);
		expect(working.ok && working.value.patch.includes("staged.txt")).toBe(false);
	});

	test("shows incoming changes from upstream", async () => {
		const { service, id, repo, remote } = await serviceWithRepo();
		const other = join(root, "other");
		await git(root, ["clone", "-q", "-b", "main", remote, other]);
		await writeFile(join(other, "incoming.txt"), "from upstream\n");
		await git(other, ["add", "."]);
		await git(other, ["commit", "-qm", "incoming"]);
		await git(other, ["push", "-q", "origin", "main"]);
		await git(repo, ["fetch", "-q", "origin"]);

		const result = await service.getDiff(id, "incoming");

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.patch).toContain("+from upstream");
	});

	test("shows outgoing changes against upstream", async () => {
		const { service, id, repo } = await serviceWithRepo();
		await writeFile(join(repo, "outgoing.txt"), "from local\n");
		await git(repo, ["add", "."]);
		await git(repo, ["commit", "-qm", "outgoing"]);

		const result = await service.getDiff(id, "outgoing");

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.patch).toContain("+from local");
	});

	test("reports no upstream rather than running a failing diff", async () => {
		const repo = await createRepo("solo");
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getDiff(id, "incoming");

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("no_upstream");
	});

	test("flags an oversized diff as truncated", async () => {
		const { service, id, repo } = await serviceWithRepo();
		const giant = Array.from({ length: 30_000 }, (_, index) => `line ${index} ${"x".repeat(80)}`);
		await writeFile(join(repo, "giant.txt"), giant.join("\n"));
		await git(repo, ["add", "giant.txt"]);
		await git(repo, ["commit", "-qm", "giant"]);
		const changed = giant.map((line) => `${line} changed`);
		await writeFile(join(repo, "giant.txt"), changed.join("\n"));

		const result = await service.getDiff(id, "working");

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.truncated).toBe(true);
		expect(Buffer.byteLength(result.value.patch, "utf8")).toBeLessThanOrEqual(MAX_DIFF_BYTES);
	});

	test("describes a binary change without dumping bytes", async () => {
		const { service, id, repo } = await serviceWithRepo();
		writeFileSync(join(repo, "blob.bin"), Buffer.from([0, 1, 2, 3]));
		await git(repo, ["add", "blob.bin"]);
		await git(repo, ["commit", "-qm", "binary"]);
		writeFileSync(join(repo, "blob.bin"), Buffer.from([0, 9, 9, 9]));

		const result = await service.getDiff(id, "working");

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.patch).toContain("Binary files");
	});
});

describe("getUntrackedDiff", () => {
	test("renders an untracked text file as a new file patch", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);
		await writeFile(join(repo, "notes.txt"), "first line\nsecond line\n");

		const result = await service.getUntrackedDiff(id, "notes.txt");

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.patch).toContain("new file mode 100644");
		expect(result.value.patch).toContain("+first line");
		expect(result.value.patch).toContain("+second line");
		expect(result.value.truncated).toBe(false);
	});

	test("refuses a path that is not an untracked status entry", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);

		const result = await service.getUntrackedDiff(id, "readme.txt");

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("invalid_path");
	});

	test("refuses an untracked path that escapes the repository", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);
		await writeFile(join(root, "outside.txt"), "outside\n");
		await writeFile(join(repo, "inside.txt"), "inside\n");

		const result = await service.getUntrackedDiff(id, "../outside.txt");

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("invalid_path");
	});

	test("reports a binary untracked file without dumping bytes", async () => {
		const repo = await createRepo();
		const service = await makeService();
		const id = await addRepo(service, repo);
		writeFileSync(join(repo, "blob.bin"), Buffer.from([0, 1, 2, 3]));

		const result = await service.getUntrackedDiff(id, "blob.bin");

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("diff_failed");
		expect(result.error.message).toContain("binary");
	});
});

describe("write operations", () => {
	const README = "readme.txt";

	async function repoWithService(name = "repo") {
		const repo = await createRepo(name);
		const service = await makeService();
		const id = await addRepo(service, repo);
		return { repo, service, id };
	}

	async function readLf(path: string): Promise<string> {
		return (await Bun.file(path).text()).replace(/\r\n/g, "\n");
	}

	async function headOf(repo: string): Promise<string> {
		return (await git(repo, ["rev-parse", "HEAD"])).trim();
	}

	async function configureIdentity(repo: string): Promise<void> {
		await git(repo, ["config", "user.name", "Write Test"]);
		await git(repo, ["config", "user.email", "write@test.example"]);
	}

	async function auditEntries(): Promise<AuditEntry[]> {
		if (!existsSync(auditFile)) return [];
		const text = await Bun.file(auditFile).text();
		return text
			.split("\n")
			.filter((line) => line.length > 0)
			.map((line) => JSON.parse(line) as AuditEntry);
	}

	function restoreEnv(name: string, value: string | undefined): void {
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
	}

	describe("stageFile", () => {
		test("stages an untracked file", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, "note.txt"), "stage me\n");

			const result = await service.stageFile(id, "note.txt");

			expect(result).toEqual({ ok: true, value: undefined });
			const status = await service.getStatus(id);
			expect(status.ok).toBe(true);
			if (!status.ok) return;
			const entry = status.value.files.find((file) => file.path === "note.txt");
			expect(entry?.indexStatus).toBe("A");
			expect(entry?.workingStatus).toBe(".");
			expect(status.value.changes.staged).toBe(1);
		});

		test("stages only the named file when its name looks like a glob", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, "a.ts"), "a\n");
			await writeFile(join(repo, "[ab].ts"), "class\n");

			const result = await service.stageFile(id, "[ab].ts");

			expect(result).toEqual({ ok: true, value: undefined });
			const staged = (await git(repo, ["diff", "--cached", "--name-only"])).trim();
			expect(staged).toBe("[ab].ts");
		});

		test("unstages only the named file when its name looks like a glob", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, "a.ts"), "a\n");
			await writeFile(join(repo, "[ab].ts"), "class\n");
			await git(repo, ["--literal-pathspecs", "add", "--", "a.ts", "[ab].ts"]);

			const result = await service.unstageFile(id, "[ab].ts");

			expect(result).toEqual({ ok: true, value: undefined });
			const staged = (await git(repo, ["diff", "--cached", "--name-only"])).trim();
			expect(staged).toBe("a.ts");
		});

		test("refuses a path that is not in the status list", async () => {
			const { service, id } = await repoWithService();

			const result = await service.stageFile(id, "missing.txt");

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("invalid_path");
			expect(result.error.message).toContain("missing.txt");
		});

		test("refuses a traversal path", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(root, "outside.txt"), "outside\n");
			await writeFile(join(repo, "inside.txt"), "inside\n");

			const result = await service.stageFile(id, "../outside.txt");

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("invalid_path");
		});

		test("refuses a conflicted file", async () => {
			const { repo, service, id } = await repoWithService();
			await git(repo, ["checkout", "-q", "-b", "side"]);
			await writeFile(join(repo, README), "side\n");
			await git(repo, ["commit", "-qam", "side"]);
			await git(repo, ["checkout", "-q", "main"]);
			await writeFile(join(repo, README), "main\n");
			await git(repo, ["commit", "-qam", "main"]);
			await git(repo, ["merge", "side"]).catch(() => "");

			const result = await service.stageFile(id, README);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("dirty_tree");
			expect(result.error.message.toLowerCase()).toContain("conflict");
			const status = await service.getStatus(id);
			if (status.ok) {
				expect(status.value.files.find((file) => file.path === README)?.kind).toBe("conflicted");
			}
		});
	});

	describe("stageAll", () => {
		test("stages modified and untracked files together", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, README), "changed\n");
			await writeFile(join(repo, "new.txt"), "new\n");

			const result = await service.stageAll(id);

			expect(result).toEqual({ ok: true, value: undefined });
			const staged = (await git(repo, ["diff", "--cached", "--name-only"])).trim().split("\n");
			expect(staged.sort()).toEqual([README, "new.txt"].sort());
		});

		test("refuses while a file is conflicted", async () => {
			const { repo, service, id } = await repoWithService();
			await git(repo, ["checkout", "-q", "-b", "side"]);
			await writeFile(join(repo, README), "side\n");
			await git(repo, ["commit", "-qam", "side"]);
			await git(repo, ["checkout", "-q", "main"]);
			await writeFile(join(repo, README), "main\n");
			await git(repo, ["commit", "-qam", "main"]);
			await git(repo, ["merge", "side"]).catch(() => "");
			await writeFile(join(repo, "new.txt"), "new\n");

			const result = await service.stageAll(id);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("dirty_tree");
			expect((await git(repo, ["ls-files", "--stage", "new.txt"])).trim()).toBe("");
		});
	});

	describe("unstageFile", () => {
		test("returns a staged file to the working tree", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, README), "changed\n");
			await git(repo, ["add", README]);

			const result = await service.unstageFile(id, README);

			expect(result).toEqual({ ok: true, value: undefined });
			const status = await service.getStatus(id);
			expect(status.ok).toBe(true);
			if (!status.ok) return;
			const entry = status.value.files.find((file) => file.path === README);
			expect(entry?.indexStatus).toBe(".");
			expect(entry?.workingStatus).toBe("M");
			expect(status.value.changes.staged).toBe(0);
		});

		test("refuses an untracked file", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, "loose.txt"), "loose\n");

			const result = await service.unstageFile(id, "loose.txt");

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("invalid_path");
			expect(result.error.message).toContain("Untracked");
		});

		test("refuses a tracked file with nothing staged", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, README), "unstaged\n");

			const result = await service.unstageFile(id, README);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("stage_failed");
			expect(result.error.message).toContain("nothing staged");
		});
	});

	describe("commitStaged", () => {
		test("commits staged changes and returns the new hash", async () => {
			const { repo, service, id } = await repoWithService();
			await configureIdentity(repo);
			await writeFile(join(repo, "feature.txt"), "feature\n");
			await git(repo, ["add", "feature.txt"]);

			const result = await service.commitStaged(id, "  feat: add feature  ");

			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.value.hash).toMatch(/^[0-9a-f]{40}$/);
			expect(result.value.shortHash).toBe(result.value.hash.slice(0, 7));
			expect(await headOf(repo)).toBe(result.value.hash);
			expect((await git(repo, ["log", "-1", "--format=%s"])).trim()).toBe("feat: add feature");
		});

		test("refuses when nothing is staged", async () => {
			const { repo, service, id } = await repoWithService();
			await configureIdentity(repo);

			const result = await service.commitStaged(id, "feat: empty");

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("nothing_staged");
		});

		test("rejects an empty, NUL, or oversized message", async () => {
			const { repo, service, id } = await repoWithService();
			await configureIdentity(repo);
			const messages = ["   \n\t ", "bad\0message", "x".repeat(5001)];

			for (const message of messages) {
				const result = await service.commitStaged(id, message);
				expect(result.ok).toBe(false);
				if (result.ok) continue;
				expect(result.error.code).toBe("commit_failed");
			}
			const empty = await service.commitStaged(id, "");
			if (!empty.ok) expect(empty.error.message).toBe("Write a commit message first.");
		});

		test.skipIf(process.platform === "win32")(
			"surfaces a failing pre-commit hook and leaves HEAD alone",
			async () => {
				const { repo, service, id } = await repoWithService();
				await configureIdentity(repo);
				const hooks = join(repo, ".git", "hooks");
				await mkdir(hooks, { recursive: true });
				const hook = join(hooks, "pre-commit");
				await writeFile(hook, "#!/bin/sh\necho 'hook says no' >&2\nexit 1\n");
				chmodSync(hook, 0o755);
				await writeFile(join(repo, README), "blocked\n");
				await git(repo, ["add", README]);
				const before = await headOf(repo);

				const result = await service.commitStaged(id, "feat: blocked");

				expect(result.ok).toBe(false);
				if (result.ok) return;
				expect(result.error.code).toBe("commit_failed");
				expect(result.error.message).toContain("hook says no");
				expect(await headOf(repo)).toBe(before);
				const entries = await auditEntries();
				expect(entries[entries.length - 1]).toMatchObject({ operation: "commit", ok: false });
			},
		);

		test("refuses to commit without a configured identity", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, README), "identity\n");
			await git(repo, ["add", README]);
			const before = await headOf(repo);
			const emptyGlobal = join(root, "empty-global");
			const emptySystem = join(root, "empty-system");
			await writeFile(emptyGlobal, "");
			await writeFile(emptySystem, "");
			const previousGlobal = process.env.GIT_CONFIG_GLOBAL;
			const previousSystem = process.env.GIT_CONFIG_SYSTEM;
			process.env.GIT_CONFIG_GLOBAL = emptyGlobal;
			process.env.GIT_CONFIG_SYSTEM = emptySystem;
			try {
				const result = await service.commitStaged(id, "feat: no identity");

				expect(result.ok).toBe(false);
				if (result.ok) return;
				expect(result.error.code).toBe("missing_identity");
				expect(result.error.message).toContain("user.name");
				expect(result.error.message).toContain("user.email");
				expect(await headOf(repo)).toBe(before);
			} finally {
				restoreEnv("GIT_CONFIG_GLOBAL", previousGlobal);
				restoreEnv("GIT_CONFIG_SYSTEM", previousSystem);
			}
		});
	});

	describe("pullRepo", () => {
		async function behindRemote(name = "repo") {
			const repo = await createRepo(name);
			const remote = await attachRemote(repo);
			const other = join(root, "other");
			await git(root, ["clone", "-q", "-b", "main", remote, other]);
			await writeFile(join(other, "remote.txt"), "remote\n");
			await git(other, ["add", "."]);
			await git(other, ["commit", "-qm", "remote change"]);
			await git(other, ["push", "-q", "origin", "main"]);
			const service = await makeService();
			const id = await addRepo(service, repo);
			return { repo, remote, other, service, id };
		}

		test("fast-forwards behind commits from the remote", async () => {
			const { repo, service, id } = await behindRemote();

			const result = await service.pullRepo(id);

			expect(result).toEqual({ ok: true, value: undefined });
			expect(await readLf(join(repo, "remote.txt"))).toBe("remote\n");
		});

		test("refuses a dirty tracked tree and changes nothing", async () => {
			const { repo, service, id } = await behindRemote();
			await writeFile(join(repo, README), "dirty\n");
			const before = await headOf(repo);

			const result = await service.pullRepo(id);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("dirty_tree");
			expect(result.error.message).toContain("1 file(s)");
			expect(await headOf(repo)).toBe(before);
		});

		test("refuses a branch without an upstream", async () => {
			const { service, id } = await repoWithService();

			const result = await service.pullRepo(id);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("no_upstream");
		});

		test("refuses a diverged branch and keeps HEAD", async () => {
			const { repo, other, service, id } = await behindRemote();
			await writeFile(join(other, "remote-2.txt"), "remote\n");
			await git(other, ["add", "."]);
			await git(other, ["commit", "-qm", "remote again"]);
			await git(other, ["push", "-q", "origin", "main"]);
			await writeFile(join(repo, "local.txt"), "local\n");
			await git(repo, ["add", "."]);
			await git(repo, ["commit", "-qm", "local"]);
			const before = await headOf(repo);

			const result = await service.pullRepo(id);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("pull_failed");
			expect(result.error.message).toContain("fast-forward");
			expect(await headOf(repo)).toBe(before);
			expect(existsSync(join(repo, "remote-2.txt"))).toBe(false);
		});
	});

	describe("pushRepo", () => {
		test("pushes an ahead commit to the remote", async () => {
			const { repo, service, id } = await repoWithService();
			const remote = await attachRemote(repo);
			await writeFile(join(repo, "more.txt"), "more\n");
			await git(repo, ["add", "."]);
			await git(repo, ["commit", "-qm", "ahead"]);

			const result = await service.pushRepo(id);

			expect(result).toEqual({ ok: true, value: undefined });
			expect((await git(remote, ["rev-parse", "main"])).trim()).toBe(await headOf(repo));
		});

		test("refuses when behind the upstream and pushes nothing", async () => {
			const { repo, service, id } = await repoWithService();
			const remote = await attachRemote(repo);
			const other = join(root, "other");
			await git(root, ["clone", "-q", "-b", "main", remote, other]);
			await writeFile(join(other, "remote.txt"), "remote\n");
			await git(other, ["add", "."]);
			await git(other, ["commit", "-qm", "remote change"]);
			await git(other, ["push", "-q", "origin", "main"]);
			await git(repo, ["fetch", "-q", "origin"]);
			const remoteBefore = (await git(remote, ["rev-parse", "main"])).trim();

			const result = await service.pushRepo(id);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("behind_upstream");
			expect(result.error.message).toContain("1 commit(s) behind origin/main");
			expect((await git(remote, ["rev-parse", "main"])).trim()).toBe(remoteBefore);
		});

		test("refuses a branch without an upstream", async () => {
			const { service, id } = await repoWithService();

			const result = await service.pushRepo(id);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("no_upstream");
		});

		test("reports an unreachable remote with git's first line", async () => {
			const { repo, service, id } = await repoWithService();
			const remote = await attachRemote(repo);
			await removeDir(remote);
			const probe = Bun.spawn(["git", "push"], {
				cwd: repo,
				stdout: "pipe",
				stderr: "pipe",
				env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
			});
			const stderr = await new Response(probe.stderr).text();
			await probe.exited;
			const expected = stderr.trim().split(/\r?\n/, 1)[0] ?? "";

			const result = await service.pushRepo(id);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("push_failed");
			expect(expected.length).toBeGreaterThan(0);
			expect(result.error.message.startsWith(expected)).toBe(true);
		});
	});

	describe("stashPush", () => {
		test("stashes tracked changes and leaves untracked files alone", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, README), "changed\n");
			await writeFile(join(repo, "loose.txt"), "loose\n");

			const result = await service.stashPush(id, "");

			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.value.message.startsWith("Saved")).toBe(true);
			expect((await git(repo, ["stash", "list"])).trim().split(/\r?\n/)).toHaveLength(1);
			expect((await git(repo, ["status", "--porcelain"])).trim()).toBe("?? loose.txt");
			expect(existsSync(join(repo, "loose.txt"))).toBe(true);
			expect(await readLf(join(repo, README))).toBe("hello\n");
		});

		test("refuses when only untracked files changed", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, "loose.txt"), "loose\n");

			const result = await service.stashPush(id, "");

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("nothing_to_stash");
			expect(result.error.message).toBe(
				"No tracked changes to stash. Untracked files are left alone.",
			);
			expect(existsSync(join(repo, "loose.txt"))).toBe(true);
		});

		test("keeps a custom stash message", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, README), "wip\n");

			const result = await service.stashPush(id, "wip: notes");

			expect(result.ok).toBe(true);
			const subject = (await git(repo, ["stash", "list", "--format=%s"])).trim();
			expect(subject).toContain("wip: notes");
		});
	});

	describe("updateSubmodules", () => {
		async function writeSubmoduleRepo() {
			const remote = join(root, "sub-remote.git");
			await git(root, ["init", "-q", "--bare", remote]);
			await git(remote, ["symbolic-ref", "HEAD", "refs/heads/main"]);

			const source = join(root, "sub-source");
			await mkdir(source, { recursive: true });
			await git(source, ["init", "-q", "-b", "main"]);
			await writeFile(join(source, "sub.txt"), "sub\n");
			await git(source, ["add", "sub.txt"]);
			await git(source, ["commit", "-qm", "sub initial"]);
			const pinned = (await git(source, ["rev-parse", "HEAD"])).trim();
			await git(source, ["remote", "add", "origin", remote]);
			await git(source, ["push", "-q", "origin", "main"]);

			const repo = await createRepo();
			await git(repo, [
				"-c",
				"protocol.file.allow=always",
				"submodule",
				"add",
				"-q",
				remote,
				"libs/sub",
			]);
			await git(repo, ["add", ".gitmodules", "libs/sub"]);
			await git(repo, ["commit", "-qm", "add submodule"]);
			const service = await makeService();
			const id = await addRepo(service, repo);
			return { repo, pinned, service, id, subPath: join(repo, "libs", "sub") };
		}

		async function submodulesOf(
			service: GitnocularsService,
			id: string,
		): Promise<SubmoduleEntry[]> {
			const result = await service.getSubmodules(id);
			expect(result.ok).toBe(true);
			if (!result.ok) return [];
			return result.value;
		}

		test("initialises a deinitialised submodule", async () => {
			const { repo, pinned, service, id, subPath } = await writeSubmoduleRepo();
			await git(repo, [
				"-c",
				"protocol.file.allow=always",
				"submodule",
				"deinit",
				"-f",
				"libs/sub",
			]);
			await removeDir(join(repo, ".git", "modules", "libs", "sub"));
			expect(existsSync(join(subPath, "sub.txt"))).toBe(false);
			const configFile = join(root, "submodule-global.cfg");
			await writeFile(configFile, '[protocol "file"]\n\tallow = always\n');
			const previousGlobal = process.env.GIT_CONFIG_GLOBAL;
			process.env.GIT_CONFIG_GLOBAL = configFile;
			try {
				const result = await service.updateSubmodules(id);

				expect(result).toEqual({ ok: true, value: undefined });
			} finally {
				restoreEnv("GIT_CONFIG_GLOBAL", previousGlobal);
			}
			const entry = (await submodulesOf(service, id)).find((item) => item.path === "libs/sub");
			expect(entry).toMatchObject({ commit: pinned, initialized: true });
			expect(existsSync(join(subPath, "sub.txt"))).toBe(true);
			expect((await git(subPath, ["rev-parse", "HEAD"])).trim()).toBe(pinned);
		});

		test("fixes an out-of-sync submodule", async () => {
			const { pinned, service, id, subPath } = await writeSubmoduleRepo();
			await git(subPath, ["switch", "-q", "-c", "moved"]);
			await writeFile(join(subPath, "moved.txt"), "moved\n");
			await git(subPath, ["add", "moved.txt"]);
			await git(subPath, ["commit", "-qm", "moved"]);

			const result = await service.updateSubmodules(id);

			expect(result).toEqual({ ok: true, value: undefined });
			expect((await git(subPath, ["rev-parse", "HEAD"])).trim()).toBe(pinned);
		});

		test("refuses a dirty submodule and changes nothing", async () => {
			const { service, id, subPath } = await writeSubmoduleRepo();
			await writeFile(join(subPath, "sub.txt"), "dirty\n");
			const before = await headOf(subPath);

			const result = await service.updateSubmodules(id);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("dirty_tree");
			expect(result.error.message).toContain("libs/sub");
			expect((await git(subPath, ["rev-parse", "HEAD"])).trim()).toBe(before);
			expect(await Bun.file(join(subPath, "sub.txt")).text()).toBe("dirty\n");
		});

		test("refuses a repository without submodules", async () => {
			const { service, id } = await repoWithService();

			const result = await service.updateSubmodules(id);

			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.error.code).toBe("submodule_failed");
			expect(result.error.message).toBe("This repository has no submodules.");
		});
	});

	describe("guardrails", () => {
		test("audits each write and logs nothing for a refusal", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, "note.txt"), "audit\n");
			const staged = await service.stageFile(id, "note.txt");
			expect(staged.ok).toBe(true);

			const refused = await service.stageFile(id, "missing.txt");
			expect(refused.ok).toBe(false);

			const entries = await auditEntries();
			expect(entries).toHaveLength(1);
			expect(entries[0]).toMatchObject({
				repo: normalizeTopLevel(await realpath(repo)),
				operation: "stage",
				args: ["--literal-pathspecs", "add", "--", "note.txt"],
				ok: true,
			});
			expect(typeof entries[0]?.at).toBe("string");
		});

		test("serializes concurrent stash operations", async () => {
			const { repo, service, id } = await repoWithService();
			await writeFile(join(repo, README), "changed\n");

			const [first, second] = await Promise.all([
				service.stashPush(id, ""),
				service.stashPush(id, "second"),
			]);

			expect(first.ok).toBe(true);
			expect(second.ok).toBe(false);
			if (second.ok) return;
			expect(second.error.code).toBe("nothing_to_stash");
			expect((await git(repo, ["stash", "list"])).trim().split(/\r?\n/)).toHaveLength(1);
		});
	});
});
