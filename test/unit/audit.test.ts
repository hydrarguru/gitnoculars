import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { AuditLog, type AuditEntry } from "../../src/bun/audit";
import { makeTempDir, removeDir } from "../helpers/temp";

let root: string;

beforeEach(async () => {
	root = await makeTempDir("audit");
});

afterEach(async () => {
	await removeDir(root);
});

function entry(overrides: Partial<AuditEntry> = {}): AuditEntry {
	return {
		at: "2026-12-11T09:00:00.000Z",
		repo: "/repos/alpha",
		operation: "stage",
		args: ["add", "--", "src/index.ts"],
		ok: true,
		...overrides,
	};
}

async function readLines(filePath: string): Promise<string[]> {
	const text = await Bun.file(filePath).text();
	return text.split("\n").filter((line) => line.length > 0);
}

describe("AuditLog", () => {
	test("writes one JSON line per record with the same fields", async () => {
		const filePath = join(root, "operations.log");
		const first = entry();

		await new AuditLog(filePath).record(first);

		const lines = await readLines(filePath);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toBe(JSON.stringify(first));
		expect(JSON.parse(lines[0] as string)).toEqual(first);
	});

	test("appends across calls and keeps order", async () => {
		const filePath = join(root, "operations.log");
		const log = new AuditLog(filePath);
		const first = entry();
		const second = entry({
			operation: "commit",
			args: ["commit", "-m", "feat: thing"],
			ok: false,
		});

		await log.record(first);
		await log.record(second);

		const lines = await readLines(filePath);
		expect(lines).toHaveLength(2);
		expect(JSON.parse(lines[0] as string)).toEqual(first);
		expect(JSON.parse(lines[1] as string)).toEqual(second);
	});

	test("creates a missing parent directory", async () => {
		const filePath = join(root, "nested", "deeper", "operations.log");

		await new AuditLog(filePath).record(entry());

		expect(await readLines(filePath)).toHaveLength(1);
	});

	test("writes only the structured fields, not file contents", async () => {
		const filePath = join(root, "operations.log");
		const record = entry({ args: ["add", "--", "notes.txt"] });

		await new AuditLog(filePath).record(record);

		const line = (await readLines(filePath))[0] as string;
		const parsed = JSON.parse(line) as Record<string, unknown>;
		expect(Object.keys(parsed).sort()).toEqual(["args", "at", "ok", "operation", "repo"]);
		expect(parsed.args).toEqual(["add", "--", "notes.txt"]);
		expect(line).not.toContain("notes.txt content");
	});

	test("does not throw when the log path is a directory", async () => {
		const log = new AuditLog(root);

		await log.record(entry());
	});

	test("does not throw when the parent path is a file", async () => {
		const blocker = join(root, "blocker");
		await Bun.write(blocker, "not a directory");
		const log = new AuditLog(join(blocker, "operations.log"));

		await log.record(entry());
	});
});
