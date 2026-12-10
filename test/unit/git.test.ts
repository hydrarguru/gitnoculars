import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findGit, createGitRunner } from "../../src/bun/git";
import { makeTempDir, removeDir } from "../helpers/temp";

let root: string;

beforeEach(async () => {
	root = await makeTempDir("git");
});

afterEach(async () => {
	await removeDir(root);
});

describe("findGit", () => {
	test("finds the system git and reports its version", async () => {
		const found = await findGit();
		expect(found).not.toBeNull();
		expect(found?.version).toMatch(/^git version /);
		expect(found?.path.length).toBeGreaterThan(0);
	});
});

describe("createGitRunner", () => {
	test("returns stdout and a zero exit code", async () => {
		const git = await findGit();
		if (!git) throw new Error("git missing");

		const runner = createGitRunner(git.path);
		const result = await runner.run(["version"], {
			cwd: process.cwd(),
			timeoutMs: 5000,
			readOnly: true,
		});

		expect(result.exitCode).toBe(0);
		expect(result.stdout).toMatch(/^git version /);
		expect(result.timedOut).toBe(false);
	});

	test("reports a failing command without throwing", async () => {
		const git = await findGit();
		if (!git) throw new Error("git missing");

		const runner = createGitRunner(git.path);
		const result = await runner.run(["definitely-not-a-command"], {
			cwd: process.cwd(),
			timeoutMs: 5000,
			readOnly: true,
		});

		expect(result.exitCode).not.toBe(0);
		expect(result.stderr.length).toBeGreaterThan(0);
	});

	test("caps stdout and flags truncation", async () => {
		if (process.platform === "win32") return;
		const script = join(root, "flood.sh");
		writeFileSync(script, "#!/bin/sh\nprintf 'abcdefghij'\n");
		chmodSync(script, 0o755);

		const runner = createGitRunner(script);
		const result = await runner.run([], {
			cwd: root,
			timeoutMs: 5000,
			readOnly: true,
			maxStdout: 4,
		});

		expect(result.stdout).toBe("abcd");
		expect(result.truncated).toBe(true);
	});

	test("kills a command that exceeds its timeout", async () => {
		if (process.platform === "win32") return;
		const script = join(root, "slow.sh");
		writeFileSync(script, "#!/bin/sh\nsleep 10\n");
		chmodSync(script, 0o755);

		const runner = createGitRunner(script);
		const started = Date.now();
		const result = await runner.run([], {
			cwd: root,
			timeoutMs: 200,
			readOnly: true,
		});

		expect(result.timedOut).toBe(true);
		expect(Date.now() - started).toBeLessThan(5000);
	});
});
