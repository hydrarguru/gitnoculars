import { describe, expect, test } from "bun:test";
import type { BranchEntry } from "../../src/shared/types";
import {
	type RawRefRow,
	isKnownBranch,
	parseForEachRef,
	selectBranches,
	switchArgs,
} from "../../src/bun/branches";

const FIELDS = "\0";

function ref(fields: [string, string, string, string, string, string?]): string {
	return fields.join(FIELDS);
}

const output = [
	ref(["main", "refs/heads/main", "*", "origin/main", "c4eeea8"]),
	ref(["feature", "refs/heads/feature", " ", "", "1111111"]),
	ref(["origin/HEAD", "refs/remotes/origin/HEAD", " ", "", "c4eeea8", "refs/remotes/origin/main"]),
	ref(["origin/main", "refs/remotes/origin/main", " ", "", "c4eeea8"]),
	ref(["origin/team/x", "refs/remotes/origin/team/x", " ", "", "2222222"]),
].join("\n");

describe("parseForEachRef", () => {
	test("reads ref fields and the symbolic target", () => {
		const rows = parseForEachRef(output);
		expect(rows).toHaveLength(5);
		expect(rows[0]).toEqual({
			name: "main",
			fullName: "refs/heads/main",
			current: true,
			upstream: "origin/main",
			head: "c4eeea8",
			symbolicTarget: null,
		});
		expect(rows[2]?.symbolicTarget).toBe("refs/remotes/origin/main");
	});
});

describe("selectBranches", () => {
	const rows: RawRefRow[] = parseForEachRef(output);

	test("keeps locals and only remote branches without a local counterpart", () => {
		const branches = selectBranches(rows);
		expect(branches.map((branch) => branch.name)).toEqual([
			"main",
			"feature",
			"origin/team/x",
		]);
	});

	test("marks the current branch", () => {
		const branches = selectBranches(rows);
		expect(branches.find((branch) => branch.current)?.name).toBe("main");
	});

	test("drops symbolic remote refs such as origin/HEAD", () => {
		const branches = selectBranches(rows);
		expect(branches.some((branch) => branch.name === "origin/HEAD")).toBe(false);
	});
});

describe("isKnownBranch", () => {
	const branches: BranchEntry[] = [
		{ name: "main", kind: "local", current: true, upstream: "origin/main", head: "c4eeea8" },
		{ name: "origin/team/x", kind: "remote", current: false, upstream: null, head: "2222222" },
	];

	test("accepts an exact listed branch", () => {
		expect(isKnownBranch(branches, "main")).toBe(true);
		expect(isKnownBranch(branches, "origin/team/x")).toBe(true);
	});

	test("rejects anything that was not listed", () => {
		expect(isKnownBranch(branches, "feature")).toBe(false);
		expect(isKnownBranch(branches, "--force")).toBe(false);
		expect(isKnownBranch(branches, "main ")).toBe(false);
	});
});

describe("switchArgs", () => {
	test("switches to a local branch with an argument separator", () => {
		const branch: BranchEntry = {
			name: "main",
			kind: "local",
			current: false,
			upstream: "origin/main",
			head: "c4eeea8",
		};
		expect(switchArgs(branch)).toEqual(["switch", "--", "main"]);
	});

	test("creates a tracking branch from a remote-only branch", () => {
		const branch: BranchEntry = {
			name: "origin/team/x",
			kind: "remote",
			current: false,
			upstream: null,
			head: "2222222",
		};
		expect(switchArgs(branch)).toEqual(["switch", "--track", "origin/team/x"]);
	});
});
