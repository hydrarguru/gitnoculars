import { describe, expect, test } from "bun:test";
import type { ChangeSummary, RepoStatus } from "../../src/shared/types";
import {
	aheadBehindLabel,
	attentionRank,
	changeBreakdown,
	changeSummaryLabel,
	filePathLabel,
	fileStatusLetter,
	relativeTime,
	sortRepos,
} from "../../src/mainview/format";

const NOW = 1_700_000_000_000;

const CLEAN_CHANGES: ChangeSummary = {
	staged: 0,
	modified: 0,
	untracked: 0,
	conflicted: 0,
	submodules: 0,
	total: 0,
};

function makeStatus(overrides: Partial<RepoStatus> = {}): RepoStatus {
	return {
		head: "1234567890abcdef",
		branch: "main",
		detached: false,
		upstream: "origin/main",
		ahead: 0,
		behind: 0,
		changes: CLEAN_CHANGES,
		files: [],
		lastFetch: NOW,
		...overrides,
	};
}

describe("relativeTime", () => {
	test("never when no timestamp is known", () => {
		expect(relativeTime(null, NOW)).toBe("never");
	});

	test("just now under one minute, including small clock skew", () => {
		expect(relativeTime(NOW, NOW)).toBe("just now");
		expect(relativeTime(NOW - 59_999, NOW)).toBe("just now");
		expect(relativeTime(NOW + 5_000, NOW)).toBe("just now");
	});

	test("minutes between one minute and one hour", () => {
		expect(relativeTime(NOW - 60_000, NOW)).toBe("1 min ago");
		expect(relativeTime(NOW - 5 * 60_000, NOW)).toBe("5 min ago");
		expect(relativeTime(NOW - 59 * 60_000, NOW)).toBe("59 min ago");
	});

	test("hours and days, with singular days", () => {
		expect(relativeTime(NOW - 60 * 60_000, NOW)).toBe("1 hr ago");
		expect(relativeTime(NOW - 23 * 60 * 60_000, NOW)).toBe("23 hr ago");
		expect(relativeTime(NOW - 24 * 60 * 60_000, NOW)).toBe("1 day ago");
		expect(relativeTime(NOW - 2 * 24 * 60 * 60_000, NOW)).toBe("2 days ago");
	});
});

describe("change labels", () => {
	test("summarises the total, or clean when nothing changed", () => {
		expect(changeSummaryLabel(CLEAN_CHANGES)).toBe("clean");
		expect(changeSummaryLabel({ ...CLEAN_CHANGES, modified: 3, total: 3 })).toBe("3 changed");
	});

	test("lists only non-zero breakdown parts", () => {
		expect(changeBreakdown(CLEAN_CHANGES)).toBe("No uncommitted changes");
		expect(
			changeBreakdown({
				staged: 1,
				modified: 2,
				untracked: 0,
				conflicted: 3,
				submodules: 0,
				total: 6,
			}),
		).toBe("1 staged · 2 modified · 3 conflicted");
	});
});

describe("aheadBehindLabel", () => {
	test("says no upstream instead of zeros", () => {
		expect(aheadBehindLabel({ upstream: null, ahead: null, behind: null })).toBe("no upstream");
	});

	test("shows arrows for the tracked branch", () => {
		expect(aheadBehindLabel({ upstream: "origin/main", ahead: 2, behind: 3 })).toBe("↑2 ↓3");
		expect(aheadBehindLabel({ upstream: "origin/main", ahead: 0, behind: 0 })).toBe("↑0 ↓0");
	});
});

describe("file helpers", () => {
	test("prefers the index status, otherwise the working tree status", () => {
		expect(
			fileStatusLetter({
				path: "a.ts",
				kind: "tracked",
				indexStatus: "A",
				workingStatus: ".",
			}),
		).toBe("A");
		expect(
			fileStatusLetter({
				path: "a.ts",
				kind: "tracked",
				indexStatus: ".",
				workingStatus: "M",
			}),
		).toBe("M");
	});

	test("marks untracked and conflicted files explicitly", () => {
		expect(
			fileStatusLetter({
				path: "new.ts",
				kind: "untracked",
				indexStatus: "?",
				workingStatus: "?",
			}),
		).toBe("?");
		expect(
			fileStatusLetter({
				path: "conflict.ts",
				kind: "conflicted",
				indexStatus: "U",
				workingStatus: "U",
			}),
		).toBe("U");
	});

	test("renders renames as old to new", () => {
		expect(
			filePathLabel({
				path: "new.ts",
				origPath: "old.ts",
				kind: "tracked",
				indexStatus: "R",
				workingStatus: ".",
			}),
		).toBe("old.ts → new.ts");
		expect(
			filePathLabel({ path: "plain.ts", kind: "tracked", indexStatus: "M", workingStatus: "." }),
		).toBe("plain.ts");
	});
});

describe("attention sorting", () => {
	const rows = [
		{ name: "clean", status: makeStatus() },
		{ name: "ahead", status: makeStatus({ ahead: 1 }) },
		{ name: "dirty", status: makeStatus({ changes: { ...CLEAN_CHANGES, modified: 1, total: 1 } }) },
		{ name: "behind", status: makeStatus({ behind: 2 }) },
		{ name: "error", status: makeStatus(), hasError: true },
	];

	test("orders error, behind, dirty, ahead, clean", () => {
		expect(sortRepos(rows, "attention").map((row) => row.name)).toEqual([
			"error",
			"behind",
			"dirty",
			"ahead",
			"clean",
		]);
	});

	test("ties fall back to name", () => {
		const tied = [
			{ name: "beta", status: makeStatus({ behind: 1 }) },
			{ name: "alpha", status: makeStatus({ behind: 1 }) },
		];
		expect(sortRepos(tied, "attention").map((row) => row.name)).toEqual(["alpha", "beta"]);
	});

	test("name mode sorts alphabetically regardless of status", () => {
		expect(sortRepos(rows, "name").map((row) => row.name)).toEqual([
			"ahead",
			"behind",
			"clean",
			"dirty",
			"error",
		]);
	});

	test("favourites stay above the rest in both modes", () => {
		const rows = [
			{ name: "alpha", status: makeStatus(), hasError: true },
			{ name: "zeta", status: makeStatus(), favourite: true },
			{ name: "beta", status: makeStatus({ behind: 1 }), favourite: true },
		];

		expect(sortRepos(rows, "name").map((row) => row.name)).toEqual(["beta", "zeta", "alpha"]);
		expect(sortRepos(rows, "attention").map((row) => row.name)).toEqual(["beta", "zeta", "alpha"]);
	});

	test("unknown statuses rank after clean and error outranks behind", () => {
		expect(attentionRank({ name: "loading" })).toBe(5);
		expect(attentionRank({ name: "clean", status: makeStatus() })).toBe(4);
		expect(
			attentionRank({ name: "broken", status: makeStatus({ behind: 4 }), hasError: true }),
		).toBe(0);
	});
});
