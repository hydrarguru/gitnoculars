export type WriteOperation =
	| "stage"
	| "unstage"
	| "commit"
	| "pull"
	| "push"
	| "stash"
	| "update-submodules";

export const WRITE_TIMEOUTS: Record<WriteOperation, number> = {
	stage: 30_000,
	unstage: 30_000,
	commit: 120_000,
	pull: 120_000,
	push: 120_000,
	stash: 30_000,
	"update-submodules": 120_000,
};

export function stageArgs(path: string): string[] {
	return ["add", "--", path];
}

export function unstageArgs(path: string): string[] {
	return ["restore", "--staged", "--", path];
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
