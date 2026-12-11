import { describe, expect, test } from "bun:test";
import {
	commitArgs,
	pullArgs,
	pushArgs,
	stageArgs,
	stashPushArgs,
	submoduleUpdateArgs,
	unstageArgs,
	WRITE_TIMEOUTS,
	type WriteOperation,
} from "../../src/bun/commands";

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
		expect(stageArgs("src/index.ts")).toEqual(["add", "--", "src/index.ts"]);
		expect(stageArgs("-n")).toEqual(["add", "--", "-n"]);
		expect(stageArgs("--force")).toEqual(["add", "--", "--force"]);
		expect(stageArgs("dir with spaces")).toEqual(["add", "--", "dir with spaces"]);
	});

	test("unstages a path behind the -- separator", () => {
		expect(unstageArgs("src/index.ts")).toEqual(["restore", "--staged", "--", "src/index.ts"]);
		expect(unstageArgs("--force")).toEqual(["restore", "--staged", "--", "--force"]);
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
	});
});

describe("guardrail invariant", () => {
	const builds = [
		() => stageArgs("--force"),
		() => unstageArgs("--force"),
		() => commitArgs("; rm -rf /"),
		() => commitArgs("--amend"),
		() => pullArgs(),
		() => pushArgs(),
		() => stashPushArgs("; rm -rf /"),
		() => stashPushArgs("--all"),
		() => submoduleUpdateArgs(),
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
