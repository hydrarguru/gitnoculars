import { describe, expect, test } from "bun:test";
import { diffArgs, trimToLastLine } from "../../src/bun/diff";

describe("diffArgs", () => {
	test("uses a plain worktree diff for working changes", () => {
		expect(diffArgs("working")).toEqual(["diff", "--no-color", "--no-ext-diff"]);
	});

	test("uses the index for staged changes", () => {
		expect(diffArgs("staged")).toEqual(["diff", "--cached", "--no-color", "--no-ext-diff"]);
	});

	test("compares HEAD against upstream for incoming changes", () => {
		expect(diffArgs("incoming")).toEqual([
			"diff",
			"--no-color",
			"--no-ext-diff",
			"HEAD...@{upstream}",
		]);
	});

	test("compares upstream against HEAD for outgoing changes", () => {
		expect(diffArgs("outgoing")).toEqual([
			"diff",
			"--no-color",
			"--no-ext-diff",
			"@{upstream}...HEAD",
		]);
	});

	test("never enables color or external diff tools", () => {
		for (const mode of ["working", "staged", "incoming", "outgoing"] as const) {
			const args = diffArgs(mode);
			expect(args).toContain("--no-color");
			expect(args).toContain("--no-ext-diff");
		}
	});
});

describe("trimToLastLine", () => {
	test("drops a partial trailing line", () => {
		expect(trimToLastLine("a\nb\npartial")).toBe("a\nb\n");
	});

	test("keeps text that already ends on a line", () => {
		expect(trimToLastLine("a\nb\n")).toBe("a\nb\n");
	});
});
