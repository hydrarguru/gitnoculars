import { describe, expect, test } from "bun:test";
import type { BranchEntry } from "../../src/shared/types";
import {
	commitArgs,
	fetchArgs,
	pullArgs,
	pushArgs,
	stageAllArgs,
	stageArgs,
	stashPushArgs,
	submoduleUpdateArgs,
	switchArgs,
	unstageArgs,
	WRITE_TIMEOUTS,
	type WriteOperation,
} from "../../src/bun/commands";

function branch(name: string, kind: BranchEntry["kind"]): BranchEntry {
	return { name, kind, current: false, upstream: null, head: "c4eeea8" };
}

const LITERAL = ["--literal-pathspecs"];

const FORBIDDEN_FLAGS = [
	"--force",
	"-f",
	"--no-verify",
	"--amend",
	"--hard",
	"--include-untracked",
	"--all",
	"--remote",
	"--rebase",
	"--autostash",
	"--no-ff",
];

function optionArgs(args: string[]): string[] {
	const options: string[] = [];
	let afterSeparator = false;
	for (let index = 0; index < args.length; index += 1) {
		if (afterSeparator) continue;
		if (args[index] === "--") {
			afterSeparator = true;
			continue;
		}
		if (args[index] === "-m") {
			index += 1;
			continue;
		}
		options.push(args[index] as string);
	}
	return options;
}

describe("argument builders", () => {
	test("stages a path behind the -- separator", () => {
		expect(stageArgs("src/index.ts")).toEqual([...LITERAL, "add", "--", "src/index.ts"]);
		expect(stageArgs("-n")).toEqual([...LITERAL, "add", "--", "-n"]);
		expect(stageArgs("--force")).toEqual([...LITERAL, "add", "--", "--force"]);
		expect(stageArgs("dir with spaces")).toEqual([...LITERAL, "add", "--", "dir with spaces"]);
	});

	test("stages everything with -A", () => {
		expect(stageAllArgs()).toEqual([...LITERAL, "add", "-A"]);
	});

	test("unstages a path behind the -- separator", () => {
		expect(unstageArgs("src/index.ts")).toEqual([
			...LITERAL,
			"restore",
			"--staged",
			"--",
			"src/index.ts",
		]);
		expect(unstageArgs("--force")).toEqual([...LITERAL, "restore", "--staged", "--", "--force"]);
	});

	test("commits with the message as one argument", () => {
		expect(commitArgs("feat: add thing")).toEqual(["commit", "-m", "feat: add thing"]);
		expect(commitArgs("; rm -rf /")).toEqual(["commit", "-m", "; rm -rf /"]);
	});

	test("pulls fast-forward only and pushes plainly", () => {
		expect(pullArgs()).toEqual(["pull", "--ff-only"]);
		expect(pushArgs()).toEqual(["push"]);
	});

	test("stashes with an optional message", () => {
		expect(stashPushArgs("")).toEqual(["stash", "push"]);
		expect(stashPushArgs("   ")).toEqual(["stash", "push"]);
		expect(stashPushArgs("wip: notes")).toEqual(["stash", "push", "-m", "wip: notes"]);
	});

	test("fetches with prune and progress, and switches behind a separator", () => {
		expect(fetchArgs()).toEqual(["fetch", "--prune", "--progress"]);
		expect(switchArgs(branch("-x", "local"))).toEqual(["switch", "--", "-x"]);
		expect(switchArgs(branch("origin/team/x", "remote"))).toEqual([
			"switch",
			"--track",
			"origin/team/x",
		]);
	});

	test("initializes submodules", () => {
		expect(submoduleUpdateArgs()).toEqual(["submodule", "update", "--init"]);
	});
});

describe("write timeouts", () => {
	const operations: WriteOperation[] = [
		"stage",
		"unstage",
		"commit",
		"pull",
		"push",
		"stash",
		"update-submodules",
		"switch",
		"fetch",
	];

	test("covers every operation with a finite, positive timeout", () => {
		for (const operation of operations) {
			const timeout = WRITE_TIMEOUTS[operation];
			expect(Number.isFinite(timeout)).toBe(true);
			expect(timeout).toBeGreaterThan(0);
		}
	});

	test("gives slow operations the longer budget", () => {
		expect(WRITE_TIMEOUTS.stage).toBe(30_000);
		expect(WRITE_TIMEOUTS.unstage).toBe(30_000);
		expect(WRITE_TIMEOUTS.stash).toBe(30_000);
		expect(WRITE_TIMEOUTS.commit).toBe(120_000);
		expect(WRITE_TIMEOUTS.pull).toBe(120_000);
		expect(WRITE_TIMEOUTS.push).toBe(120_000);
		expect(WRITE_TIMEOUTS["update-submodules"]).toBe(120_000);
		expect(WRITE_TIMEOUTS.switch).toBe(30_000);
		expect(WRITE_TIMEOUTS.fetch).toBe(60_000);
	});
});

describe("guardrail invariant", () => {
	const builds = [
		() => stageArgs("--force"),
		() => stageAllArgs(),
		() => unstageArgs("--force"),
		() => commitArgs("; rm -rf /"),
		() => commitArgs("--amend"),
		() => pullArgs(),
		() => pushArgs(),
		() => stashPushArgs("; rm -rf /"),
		() => stashPushArgs("--all"),
		() => submoduleUpdateArgs(),
		() => fetchArgs(),
		() => switchArgs(branch("--orphan", "local")),
		() => switchArgs(branch("--orphan", "remote")),
	];

	test("no hostile input becomes a git flag", () => {
		for (const build of builds) {
			const args = build();
			for (const flag of FORBIDDEN_FLAGS) {
				expect(optionArgs(args)).not.toContain(flag);
			}
		}
	});

	test("every emitted argument is a plain string, never a shell fragment", () => {
		for (const build of builds) {
			for (const arg of build()) {
				expect(typeof arg).toBe("string");
				expect(arg).not.toContain("\0");
			}
		}
	});
});
