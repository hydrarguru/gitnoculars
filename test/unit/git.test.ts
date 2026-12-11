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

	test("streams stderr lines split on CR and LF and keeps the final output", async () => {
		if (process.platform === "win32") return;
		const script = join(root, "progress.sh");
		writeFileSync(
			script,
			"#!/bin/sh\nprintf 'first line\\rsecond line\\nthird line\\r\\n' >&2\nprintf 'stdout data'\nexit 3\n",
		);
		chmodSync(script, 0o755);

		const runner = createGitRunner(script);
		const options = { cwd: root, timeoutMs: 5000, readOnly: true };
		const lines: string[] = [];
		const streamed = await runner.runStreaming([], options, (line) => lines.push(line));
		const plain = await runner.run([], options);

		expect(lines).toEqual(["first line", "second line", "third line"]);
		expect(streamed.stdout).toBe(plain.stdout);
		expect(streamed.stderr).toBe(plain.stderr);
		expect(streamed.exitCode).toBe(3);
		expect(streamed.exitCode).toBe(plain.exitCode);
		expect(streamed.timedOut).toBe(false);
		expect(streamed.truncated).toBe(false);
	});

	test("drains stdout while streaming so a large output does not block", async () => {
		if (process.platform === "win32") return;
		const script = join(root, "flood-stream.sh");
		writeFileSync(
			script,
			"#!/bin/sh\nhead -c 200000 /dev/zero | tr '\\0' 'a'\nprintf 'tail line\\r' >&2\n",
		);
		chmodSync(script, 0o755);

		const runner = createGitRunner(script);
		const lines: string[] = [];
		const result = await runner.runStreaming(
			[],
			{ cwd: root, timeoutMs: 5000, readOnly: true },
			(line) => lines.push(line),
		);

		expect(result.stdout).toHaveLength(200000);
		expect(lines).toEqual(["tail line"]);
	});
});
