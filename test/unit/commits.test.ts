import { describe, expect, test } from "bun:test";
import { COMMIT_PAGE_SIZE, commitLogArgs, parseLog } from "../../src/bun/commits";

function record(fields: [string, string, string, string, string]): string {
	return fields.join("\0");
}

const output =
	[
		record(["a".repeat(40), "aaaaaaa", "Ada Lovelace", "1700000000", "Add commit list"]),
		record(["b".repeat(40), "bbbbbbb", "Lin Chen", "1690000000", "Initial commit"]),
	].join("\0") + "\0";

describe("parseLog", () => {
	test("reads each NUL-separated commit", () => {
		expect(parseLog(output)).toEqual([
			{
				hash: "a".repeat(40),
				shortHash: "aaaaaaa",
				subject: "Add commit list",
				author: "Ada Lovelace",
				committedAt: 1_700_000_000_000,
			},
			{
				hash: "b".repeat(40),
				shortHash: "bbbbbbb",
				subject: "Initial commit",
				author: "Lin Chen",
				committedAt: 1_690_000_000_000,
			},
		]);
	});

	test("returns no commits for empty output", () => {
		expect(parseLog("")).toEqual([]);
	});

	test("ignores incomplete trailing fields", () => {
		expect(parseLog("partial\0record")).toEqual([]);
	});
});

describe("commitLogArgs", () => {
	test("asks for one extra commit and skips earlier pages", () => {
		const args = commitLogArgs(COMMIT_PAGE_SIZE);

		expect(args).toContain(`--max-count=${COMMIT_PAGE_SIZE + 1}`);
		expect(args).toContain(`--skip=${COMMIT_PAGE_SIZE}`);
		expect(args).toContain("HEAD");
	});
});
