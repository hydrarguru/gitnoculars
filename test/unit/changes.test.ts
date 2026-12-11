import { describe, expect, test } from "bun:test";
import { trackedChangeCount } from "../../src/shared/changes";

describe("trackedChangeCount", () => {
	test("counts a file that is both staged and modified once", () => {
		const changes = {
			staged: 1,
			modified: 1,
			untracked: 0,
			conflicted: 0,
			submodules: 0,
			total: 1,
		};
		expect(trackedChangeCount(changes)).toBe(1);
	});

	test("ignores untracked files", () => {
		const changes = {
			staged: 0,
			modified: 1,
			untracked: 2,
			conflicted: 0,
			submodules: 0,
			total: 3,
		};
		expect(trackedChangeCount(changes)).toBe(1);
	});
});
