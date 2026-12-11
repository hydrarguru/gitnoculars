import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { parseStatus } from "../../src/bun/status";
import { findUntrackedEntry, untrackedDiff } from "../../src/bun/untracked";
import { git, makeTempDir, removeDir, writeFile } from "../helpers/temp";

let root: string;

beforeEach(async () => {
	root = await makeTempDir("untracked-integration");
});

afterEach(async () => {
	await removeDir(root);
});

async function createRepo(): Promise<string> {
	const repo = join(root, "repo");
	await mkdir(repo, { recursive: true });
	await git(repo, ["init", "-q", "-b", "main"]);
	await writeFile(join(repo, ".gitignore"), "ignored.txt\n");
	await writeFile(join(repo, "readme.txt"), "hello\n");
	await git(repo, ["add", "."]);
	await git(repo, ["commit", "-qm", "initial"]);
	return repo;
}

async function statusFiles(repo: string) {
	const output = await git(repo, ["status", "--porcelain=v2", "--branch", "-z"]);
	return parseStatus(output).files;
}

describe("untracked file diff", () => {
	test("diffs an untracked file that status reports", async () => {
		const repo = await createRepo();
		await writeFile(join(repo, "notes.txt"), "alpha\nbeta\n");

		const entry = findUntrackedEntry(await statusFiles(repo), "notes.txt");
		expect(entry).not.toBeNull();
		if (entry === null) return;

		const result = await untrackedDiff(await realpath(repo), entry.path);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value).toEqual({
			mode: "working",
			patch:
				"diff --git a/notes.txt b/notes.txt\n" +
				"new file mode 100644\n" +
				"--- /dev/null\n" +
				"+++ b/notes.txt\n" +
				"@@ -0,0 +1,2 @@\n" +
				"+alpha\n" +
				"+beta\n",
			truncated: false,
		});
	});

	test("rejects a file git ignores and a tracked file", async () => {
		const repo = await createRepo();
		await writeFile(join(repo, "ignored.txt"), "secret\n");
		await writeFile(join(repo, "readme.txt"), "changed\n");
		const files = await statusFiles(repo);

		expect(findUntrackedEntry(files, "ignored.txt")).toBeNull();
		expect(findUntrackedEntry(files, "readme.txt")).toBeNull();
	});
});
