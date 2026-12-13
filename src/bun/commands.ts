import type { BranchEntry } from "../shared/types";

export type WriteOperation =
	| "stage"
	| "unstage"
	| "commit"
	| "pull"
	| "push"
	| "stash"
	| "update-submodules"
	| "switch"
	| "fetch";

export const WRITE_TIMEOUTS: Record<WriteOperation, number> = {
	stage: 30_000,
	unstage: 30_000,
	commit: 120_000,
	pull: 120_000,
	push: 120_000,
	stash: 30_000,
	"update-submodules": 120_000,
	switch: 30_000,
	fetch: 60_000,
};

const LITERAL_PATHSPECS = ["--literal-pathspecs"];

export function stageArgs(path: string): string[] {
	return [...LITERAL_PATHSPECS, "add", "--", path];
}

export function stageAllArgs(): string[] {
	return [...LITERAL_PATHSPECS, "add", "-A"];
}

export function unstageArgs(path: string): string[] {
	return [...LITERAL_PATHSPECS, "restore", "--staged", "--", path];
}

export function commitArgs(message: string): string[] {
	return ["commit", "-m", message];
}

export function pullArgs(): string[] {
	return ["pull", "--ff-only"];
}

export function pushArgs(): string[] {
	return ["push"];
}

export function stashPushArgs(message: string): string[] {
	return message.trim().length === 0 ? ["stash", "push"] : ["stash", "push", "-m", message];
}

export function submoduleUpdateArgs(): string[] {
	return ["submodule", "update", "--init"];
}

export function fetchArgs(): string[] {
	return ["fetch", "--prune", "--progress"];
}

export function switchArgs(branch: BranchEntry): string[] {
	return branch.kind === "remote"
		? ["switch", "--track", branch.name]
		: ["switch", "--", branch.name];
}
