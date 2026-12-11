import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, realpath, symlink } from "node:fs/promises";
import { join } from "node:path";
import { MAX_DIFF_BYTES } from "../../src/bun/git";
import { findUntrackedEntry, untrackedDiff } from "../../src/bun/untracked";
import type { ChangedFile, DiffResult } from "../../src/shared/types";
import { makeTempDir, removeDir, writeFile } from "../helpers/temp";

let root: string;
let repo: string;
let repoRoot: string;

beforeEach(async () => {
	root = await makeTempDir("untracked");
	repo = join(root, "repo");
	await mkdir(repo, { recursive: true });
	repoRoot = await realpath(repo);
});

afterEach(async () => {
	await removeDir(root);
});

async function ok(path: string): Promise<DiffResult> {
	const result = await untrackedDiff(repoRoot, path);
	if (!result.ok) throw new Error(result.error.message);
	return result.value;
}

async function failure(path: string): Promise<{ code: string; message: string }> {
	const result = await untrackedDiff(repoRoot, path);
	if (result.ok) throw new Error(`expected ${path} to fail`);
	return result.error;
}

describe("findUntrackedEntry", () => {
	const files: ChangedFile[] = [
		{ path: "tracked.txt", kind: "tracked", indexStatus: "M", workingStatus: "M" },
		{ path: "new.txt", kind: "untracked", indexStatus: "?", workingStatus: "?" },
		{ path: "conflict.txt", kind: "conflicted", indexStatus: "U", workingStatus: "U" },
	];

	test("returns the matching untracked entry", () => {
		expect(findUntrackedEntry(files, "new.txt")?.path).toBe("new.txt");
	});

	test("rejects tracked, conflicted, unknown, absolute and parent paths", () => {
		expect(findUntrackedEntry(files, "tracked.txt")).toBeNull();
		expect(findUntrackedEntry(files, "conflict.txt")).toBeNull();
		expect(findUntrackedEntry(files, "missing.txt")).toBeNull();
		expect(findUntrackedEntry(files, join(repo, "new.txt"))).toBeNull();
		expect(findUntrackedEntry(files, "../new.txt")).toBeNull();
	});
});

describe("untrackedDiff", () => {
	test("builds an all-added patch for a text file", async () => {
		await writeFile(join(repo, "new.txt"), "first\nsecond\n");

		const result = await ok("new.txt");

		expect(result.mode).toBe("working");
		expect(result.truncated).toBe(false);
		expect(result.patch).toBe(
			"diff --git a/new.txt b/new.txt\n" +
				"new file mode 100644\n" +
				"--- /dev/null\n" +
				"+++ b/new.txt\n" +
				"@@ -0,0 +1,2 @@\n" +
				"+first\n" +
				"+second\n",
		);
	});

	test("returns headers without a hunk for an empty file", async () => {
		await writeFile(join(repo, "empty.txt"), "");

		expect((await ok("empty.txt")).patch).toBe(
			"diff --git a/empty.txt b/empty.txt\n" +
				"new file mode 100644\n" +
				"--- /dev/null\n" +
				"+++ b/empty.txt\n",
		);
	});

	test("keeps a final line without a newline", async () => {
		await writeFile(join(repo, "no-newline.txt"), "no newline at end");

		const patch = (await ok("no-newline.txt")).patch;

		expect(patch).toContain("@@ -0,0 +1,1 @@\n");
		expect(patch.endsWith("+no newline at end\n")).toBe(true);
	});

	test("preserves carriage returns inside CRLF lines", async () => {
		await writeFile(join(repo, "crlf.txt"), "first\r\nsecond\r\n");

		expect((await ok("crlf.txt")).patch).toContain("@@ -0,0 +1,2 @@\n+first\r\n+second\r\n");
	});

	test("quotes a path with spaces and non-ASCII characters", async () => {
		await writeFile(join(repo, "spaced name ü.txt"), "hi\n");

		const patch = (await ok("spaced name ü.txt")).patch;

		expect(patch).toContain('diff --git "a/spaced name ü.txt" "b/spaced name ü.txt"\n');
		expect(patch).toContain('+++ "b/spaced name ü.txt"\n');
		expect(patch).toContain("+hi\n");
	});

	test("refuses a binary file without dumping its contents", async () => {
		await writeFile(join(repo, "binary.bin"), "abc\u0000def");

		const error = await failure("binary.bin");

		expect(error.code).toBe("diff_failed");
		expect(error.message).toContain("binary");
		expect(error.message).not.toContain("abc");
	});

	test("truncates an oversize file at the last complete line", async () => {
		const line = "line of text\n";
		const repeats = Math.ceil((MAX_DIFF_BYTES + 4096) / line.length);
		await writeFile(join(repo, "large.txt"), line.repeat(repeats));

		const result = await ok("large.txt");

		expect(result.truncated).toBe(true);
		const added = result.patch
			.split("\n")
			.filter((entry) => entry.startsWith("+") && !entry.startsWith("+++"));
		expect(added.length).toBeGreaterThan(1);
		expect(added.every((entry) => entry === "+line of text")).toBe(true);
		expect(result.patch.length).toBeLessThan(MAX_DIFF_BYTES + 200_000);
	});

	test("refuses a symlink instead of following it", async () => {
		await writeFile(join(root, "target.txt"), "secret\n");
		await symlink(join(root, "target.txt"), join(repo, "link.txt"));

		const error = await failure("link.txt");

		expect(error.code).toBe("diff_failed");
		expect(error.message).toContain("symbolic link");
	});

	test("refuses a parent-directory traversal", async () => {
		await writeFile(join(root, "outside.txt"), "secret\n");

		const error = await failure("../outside.txt");

		expect(error.code).toBe("diff_failed");
		expect(error.message).toContain("outside");
	});

	test("refuses a path that escapes through a directory symlink", async () => {
		const outside = join(root, "outside-dir");
		await mkdir(outside);
		await writeFile(join(outside, "secret.txt"), "secret\n");
		await symlink(outside, join(repo, "leak"));

		const error = await failure("leak/secret.txt");

		expect(error.code).toBe("diff_failed");
		expect(error.message).toContain("outside");
	});

	test("refuses an absolute path", async () => {
		await writeFile(join(repo, "new.txt"), "first\n");

		const error = await failure(join(repo, "new.txt"));

		expect(error.code).toBe("diff_failed");
		expect(error.message).toContain("relative path");
	});

	test("refuses a directory", async () => {
		await mkdir(join(repo, "folder"));
		await writeFile(join(repo, "folder", "file.txt"), "x\n");

		const error = await failure("folder");

		expect(error.code).toBe("diff_failed");
		expect(error.message).toContain("folder");
	});

	test("refuses a path that is no longer there", async () => {
		const error = await failure("gone.txt");

		expect(error.code).toBe("diff_failed");
		expect(error.message).toContain("Refresh");
	});
});
