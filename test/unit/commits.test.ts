import { describe, expect, test } from "bun:test";
import { GRAPH_PAGE_SIZE, commitGraphArgs, parseGraphLog } from "../../src/bun/commits";
import type { CommitNode } from "../../src/shared/types";

type Fields = [string, string, string, string, string, string, string];

function record(fields: Fields): string {
	return fields.join("\0");
}

const HASH_A = "a".repeat(40);
const HASH_B = "b".repeat(40);
const HASH_C = "c".repeat(40);
const HASH_D = "d".repeat(40);
const HASH_E = "e".repeat(40);
const HASH_F = "f".repeat(40);

const ROOT = record([HASH_A, "aaaaaaa", "", "Ada Lovelace", "1700000000", "", "Initial commit"]);
const MERGE = record([
	HASH_B,
	"bbbbbbb",
	`${HASH_C} ${HASH_D}`,
	"Lin Chen",
	"1690000000",
	"HEAD -> main, origin/main, tag: v1",
	"Merge side",
]);

describe("parseGraphLog", () => {
	test("reads each NUL-separated commit with parents, refs, and time", () => {
		const output = [ROOT, MERGE].join("\0") + "\0";

		expect(parseGraphLog(output)).toEqual<CommitNode[]>([
			{
				hash: HASH_A,
				shortHash: "aaaaaaa",
				parents: [],
				subject: "Initial commit",
				author: "Ada Lovelace",
				committedAt: 1_700_000_000_000,
				refs: [],
			},
			{
				hash: HASH_B,
				shortHash: "bbbbbbb",
				parents: [HASH_C, HASH_D],
				subject: "Merge side",
				author: "Lin Chen",
				committedAt: 1_690_000_000_000,
				refs: ["HEAD -> main", "origin/main", "tag: v1"],
			},
		]);
	});

	test("splits an octopus merge into every parent", () => {
		const octopus = record([
			HASH_A,
			"aaaaaaa",
			`${HASH_B} ${HASH_C} ${HASH_D} ${HASH_E} ${HASH_F}`,
			"Ada Lovelace",
			"1700000000",
			"",
			"Octopus",
		]);

		const [commit] = parseGraphLog(octopus);

		expect(commit?.parents).toEqual([HASH_B, HASH_C, HASH_D, HASH_E, HASH_F]);
	});

	test("keeps a subject with unusual characters intact", () => {
		const subject = `fix: "quotes", commas, \t tabs, and 日本語 — ok`;
		const unusual = record([HASH_A, "aaaaaaa", "", "Ada", "1700000000", "", subject]);

		expect(parseGraphLog(unusual)[0]?.subject).toBe(subject);
	});

	test("returns no commits for empty output", () => {
		expect(parseGraphLog("")).toEqual([]);
	});

	test("ignores incomplete trailing fields", () => {
		expect(parseGraphLog("partial\0record")).toEqual([]);
		expect(parseGraphLog(`${ROOT}\0partial\0record`)).toHaveLength(1);
	});

	test("tolerates the trailing NUL that -z adds", () => {
		expect(parseGraphLog(`${ROOT}\0`)).toEqual(parseGraphLog(ROOT));
	});

	test("does not throw on a record missing its hash", () => {
		const missingHash = record(["", "aaaaaaa", "", "Ada", "1700000000", "", "Broken"]);

		expect(parseGraphLog(missingHash)).toEqual([]);
	});

	test("falls back to zero when the timestamp is not a number", () => {
		const badTime = record([HASH_A, "aaaaaaa", "", "Ada", "not-a-time", "", "When"]);

		expect(parseGraphLog(badTime)[0]?.committedAt).toBe(0);
	});
});

describe("commitGraphArgs", () => {
	test("asks for one extra commit and skips earlier pages in topo order", () => {
		const args = commitGraphArgs(GRAPH_PAGE_SIZE, true);

		expect(args).toContain(`--max-count=${GRAPH_PAGE_SIZE + 1}`);
		expect(args).toContain(`--skip=${GRAPH_PAGE_SIZE}`);
		expect(args).toContain("--topo-order");
		expect(args).toContain("--no-color");
		expect(args).toContain("-z");
		expect(args).toContain("--all");
		expect(args).not.toContain("HEAD");
	});

	test("limits history to HEAD when all is false", () => {
		const args = commitGraphArgs(0, false);

		expect(args).toContain("HEAD");
		expect(args).not.toContain("--all");
	});

	test("requests every field the parser reads", () => {
		const format = commitGraphArgs(0, true).find((arg) => arg.startsWith("--format=")) ?? "";

		expect(format).toContain("%H");
		expect(format).toContain("%h");
		expect(format).toContain("%P");
		expect(format).toContain("%an");
		expect(format).toContain("%at");
		expect(format).toContain("%D");
		expect(format).toContain("%s");
	});
});
