import { describe, expect, test } from "bun:test";
import { parseProgressLine } from "../../src/bun/fetchProgress";

describe("parseProgressLine", () => {
	test("parses a percentage with multiple spaces", () => {
		expect(parseProgressLine("Receiving objects:  45% (45/100)")).toEqual({
			phase: "Receiving objects",
			percent: 45,
		});
	});

	test("parses 0 and 100 percent", () => {
		expect(parseProgressLine("Receiving objects:   0% (1/100)")).toEqual({
			phase: "Receiving objects",
			percent: 0,
		});
		expect(parseProgressLine("Resolving deltas: 100% (12/12), done.")).toEqual({
			phase: "Resolving deltas",
			percent: 100,
		});
	});

	test("parses a percentage followed by transfer statistics", () => {
		expect(parseProgressLine("Receiving objects:  45% (45/100), 1.20 MiB | 300.00 KiB/s")).toEqual({
			phase: "Receiving objects",
			percent: 45,
		});
	});

	test("parses every phase git reports", () => {
		const lines = [
			"Enumerating objects: 12, done.",
			"Counting objects:  30% (3/10)",
			"Compressing objects:  60% (6/10)",
			"Receiving objects:  90% (9/10)",
			"Resolving deltas: 100% (10/10), done.",
			"Updating references:  50% (1/2)",
			"Updating files: 100% (10/10), done.",
		];
		expect(lines.map((line) => parseProgressLine(line)?.phase)).toEqual([
			"Enumerating objects",
			"Counting objects",
			"Compressing objects",
			"Receiving objects",
			"Resolving deltas",
			"Updating references",
			"Updating files",
		]);
	});

	test("parses a phase line without a percentage", () => {
		expect(parseProgressLine("Enumerating objects: 12, done.")).toEqual({
			phase: "Enumerating objects",
			percent: null,
		});
	});

	test("strips a trailing carriage return", () => {
		expect(parseProgressLine("Receiving objects:  45% (45/100)\r")).toEqual({
			phase: "Receiving objects",
			percent: 45,
		});
	});

	test("ignores remote sideband lines", () => {
		expect(parseProgressLine("remote: Counting objects:  45% (45/100)")).toBeNull();
		expect(parseProgressLine("remote: Enumerating objects: 12, done.")).toBeNull();
	});

	test("ignores empty lines and blank padding", () => {
		expect(parseProgressLine("")).toBeNull();
		expect(parseProgressLine("   ")).toBeNull();
		expect(parseProgressLine("\r")).toBeNull();
	});

	test("ignores fetch summary lines", () => {
		expect(parseProgressLine("From github.com:owner/repo")).toBeNull();
		expect(parseProgressLine(" * branch            main       -> FETCH_HEAD")).toBeNull();
	});

	test("ignores partial fragments and unknown lines", () => {
		expect(parseProgressLine("Receiving ob")).toBeNull();
		expect(parseProgressLine("Receiving objects:")).toBeNull();
		expect(parseProgressLine("Receiving objects:  45")).toBeNull();
		expect(parseProgressLine("fatal: unable to access remote")).toBeNull();
	});
});
