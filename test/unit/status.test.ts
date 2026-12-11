import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fetchHeadMtimeMs, parseStatus } from "../../src/bun/status";
import { makeTempDir, removeDir } from "../helpers/temp";

function nulRecords(...records: string[]): string {
	return records.join("\0") + "\0";
}

describe("parseStatus", () => {
	test("reads branch metadata and every entry type", () => {
		const output = nulRecords(
			"# branch.oid 805d19e8af4773b2b5b18a23acd2599b1971dccf",
			"# branch.head main",
			"# branch.upstream origin/main",
			"# branch.ab +2 -3",
			"1 A. N... 100644 100644 100644 1111111 2222222 staged.ts",
			"1 .M N... 100644 100644 100644 3333333 4444444 modified.ts",
			"2 R. N... 100644 100644 100644 5555555 6666666 R100 renamed.ts",
			"old.ts",
			"u UU N... 100644 100644 100644 100644 7777777 8888888 9999999 conflicted.ts",
			"? untracked.txt",
		);

		const status = parseStatus(output);

		expect(status.branch).toBe("main");
		expect(status.detached).toBe(false);
		expect(status.head).toBe("805d19e8af4773b2b5b18a23acd2599b1971dccf");
		expect(status.upstream).toBe("origin/main");
		expect(status.ahead).toBe(2);
		expect(status.behind).toBe(3);
		expect(status.files).toEqual([
			{ path: "staged.ts", kind: "tracked", indexStatus: "A", workingStatus: "." },
			{ path: "modified.ts", kind: "tracked", indexStatus: ".", workingStatus: "M" },
			{
				path: "renamed.ts",
				origPath: "old.ts",
				kind: "tracked",
				indexStatus: "R",
				workingStatus: ".",
			},
			{ path: "conflicted.ts", kind: "conflicted", indexStatus: "U", workingStatus: "U" },
			{ path: "untracked.txt", kind: "untracked", indexStatus: "?", workingStatus: "?" },
		]);
		expect(status.changes).toEqual({
			staged: 2,
			modified: 1,
			untracked: 1,
			conflicted: 1,
			submodules: 0,
			total: 5,
		});
	});

	test("attaches submodule flags to tracked and renamed entries", () => {
		const status = parseStatus(
			nulRecords(
				"# branch.head main",
				"1 .M S.M. 160000 160000 160000 1111111 2222222 vendor/dirty",
				"1 .M S.MU 160000 160000 160000 3333333 4444444 vendor/untracked",
				"2 R. SCMU 160000 160000 160000 5555555 6666666 R100 vendor/moved",
				"vendor/old",
			),
		);

		expect(status.files.map((file) => file.submodule)).toEqual([
			{ commitChanged: false, modified: true, untracked: false },
			{ commitChanged: false, modified: true, untracked: true },
			{ commitChanged: true, modified: true, untracked: true },
		]);
		expect(status.changes).toEqual({
			staged: 1,
			modified: 2,
			untracked: 0,
			conflicted: 0,
			submodules: 3,
			total: 3,
		});
	});

	test("leaves a plain entry without submodule flags", () => {
		const status = parseStatus(
			nulRecords("1 A. N... 100644 100644 100644 1111111 2222222 plain.txt"),
		);

		expect(status.files[0]?.submodule).toBeUndefined();
		expect(status.changes.submodules).toBe(0);
	});

	test("marks a detached HEAD", () => {
		const status = parseStatus(
			nulRecords("# branch.oid abcdef1234567890", "# branch.head (detached)"),
		);

		expect(status.detached).toBe(true);
		expect(status.branch).toBeNull();
		expect(status.head).toBe("abcdef1234567890");
		expect(status.upstream).toBeNull();
		expect(status.ahead).toBeNull();
		expect(status.behind).toBeNull();
		expect(status.files).toEqual([]);
	});

	test("treats an unborn branch as having no head", () => {
		const status = parseStatus(nulRecords("# branch.oid (initial)", "# branch.head main"));

		expect(status.branch).toBe("main");
		expect(status.head).toBeNull();
	});

	test("parses newline output with CRLF line endings", () => {
		const output = [
			"# branch.oid abc",
			"# branch.head feature",
			"# branch.upstream origin/feature",
			"# branch.ab +1 -0",
			"? notes with spaces.txt",
		].join("\r\n");

		const status = parseStatus(output);

		expect(status.branch).toBe("feature");
		expect(status.ahead).toBe(1);
		expect(status.changes.untracked).toBe(1);
		expect(status.files[0]?.path).toBe("notes with spaces.txt");
	});

	test("counts a rename as one file and keeps unstaged rename status", () => {
		const status = parseStatus(
			nulRecords(
				"# branch.head main",
				"2 R. N... 100644 100644 100644 aaa bbb R100 new name.txt",
				"old name.txt",
			),
		);

		expect(status.changes.total).toBe(1);
		expect(status.changes.staged).toBe(1);
		expect(status.files[0]).toMatchObject({
			path: "new name.txt",
			origPath: "old name.txt",
			indexStatus: "R",
		});
	});
});

describe("fetchHeadMtimeMs", () => {
	test("returns the FETCH_HEAD mtime", async () => {
		const root = await makeTempDir("fetch-head");
		try {
			await mkdir(join(root, ".git"), { recursive: true });
			const fetchHead = join(root, ".git", "FETCH_HEAD");
			writeFileSync(fetchHead, "abc\n");
			const expected = new Date(1700000000000);
			const { utimesSync } = await import("node:fs");
			utimesSync(fetchHead, expected, expected);

			expect(await fetchHeadMtimeMs(root)).toBe(1700000000000);
		} finally {
			await removeDir(root);
		}
	});

	test("returns null when FETCH_HEAD is absent", async () => {
		const root = await makeTempDir("fetch-head-missing");
		try {
			await mkdir(join(root, ".git"), { recursive: true });
			expect(await fetchHeadMtimeMs(root)).toBeNull();
		} finally {
			await removeDir(root);
		}
	});

	test("follows a .git file to a worktree git directory", async () => {
		const root = await makeTempDir("fetch-head-worktree");
		try {
			const gitDir = join(root, "real-git-dir");
			const worktree = join(root, "worktree");
			await mkdir(gitDir, { recursive: true });
			await mkdir(worktree, { recursive: true });
			writeFileSync(join(gitDir, "FETCH_HEAD"), "abc\n");
			const { utimesSync } = await import("node:fs");
			const expected = new Date(1700000123000);
			utimesSync(join(gitDir, "FETCH_HEAD"), expected, expected);
			writeFileSync(join(worktree, ".git"), `gitdir: ../real-git-dir\n`);

			expect(await fetchHeadMtimeMs(worktree)).toBe(1700000123000);
		} finally {
			await removeDir(root);
		}
	});
});
