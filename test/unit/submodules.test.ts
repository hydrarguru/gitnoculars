import { describe, expect, test } from "bun:test";
import { parseSubmoduleStatus, submoduleStatusArgs } from "../../src/bun/submodules";

const SHA = "805d19e8af4773b2b5b18a23acd2599b1971dccf";

describe("submoduleStatusArgs", () => {
	test("reads the pinned index commit", () => {
		expect(submoduleStatusArgs()).toEqual(["submodule", "status", "--cached"]);
	});
});

describe("parseSubmoduleStatus", () => {
	test("parses initialized, out-of-sync, uninitialized, and conflicted entries", () => {
		const output = [
			` ${SHA} vendor/clean (heads/main)`,
			`+${SHA} vendor/moved (heads/feature)`,
			`-${SHA} vendor/missing`,
			`U${SHA} vendor/conflict`,
		].join("\n");

		expect(parseSubmoduleStatus(output)).toEqual([
			{ path: "vendor/clean", commit: SHA, initialized: true, outOfSync: false },
			{ path: "vendor/moved", commit: SHA, initialized: true, outOfSync: true },
			{ path: "vendor/missing", commit: SHA, initialized: false, outOfSync: false },
			{ path: "vendor/conflict", commit: SHA, initialized: true, outOfSync: true },
		]);
	});

	test("strips the description and keeps spaces in the path", () => {
		const output = ` ${SHA} libs/my module (v1.2.0-2-gabc1234)\n`;

		expect(parseSubmoduleStatus(output)).toEqual([
			{ path: "libs/my module", commit: SHA, initialized: true, outOfSync: false },
		]);
	});

	test("accepts CRLF line endings", () => {
		const output = ` ${SHA} vendor/one (heads/main)\r\n-${SHA} vendor/two\r\n`;

		expect(parseSubmoduleStatus(output).map((entry) => entry.path)).toEqual([
			"vendor/one",
			"vendor/two",
		]);
	});

	test("returns no entries for empty output", () => {
		expect(parseSubmoduleStatus("")).toEqual([]);
		expect(parseSubmoduleStatus("\n\r\n")).toEqual([]);
	});

	test("skips malformed lines", () => {
		const output = [
			"not a submodule line",
			`X${SHA} vendor/unknown-prefix`,
			` ${SHA}`,
			` vendor/one (heads/main)`,
			` ${SHA} vendor/valid`,
		].join("\n");

		expect(parseSubmoduleStatus(output)).toEqual([
			{ path: "vendor/valid", commit: SHA, initialized: true, outOfSync: false },
		]);
	});
});
