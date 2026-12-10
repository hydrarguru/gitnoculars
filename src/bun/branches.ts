import type { BranchEntry } from "../shared/types";

export interface RawRefRow {
	name: string;
	fullName: string;
	current: boolean;
	upstream: string | null;
	head: string;
	symbolicTarget: string | null;
}

const LOCAL_PREFIX = "refs/heads/";
const REMOTE_PREFIX = "refs/remotes/";

export function parseForEachRef(output: string): RawRefRow[] {
	const rows: RawRefRow[] = [];
	for (const line of output.split("\n")) {
		if (line.length === 0) continue;
		const [name, fullName, current, upstream, head, symbolicTarget] = line.split("\0");
		if (!name || !fullName || !head) continue;
		rows.push({
			name,
			fullName,
			current: current === "*",
			upstream: upstream ? upstream : null,
			head,
			symbolicTarget: symbolicTarget ? symbolicTarget : null,
		});
	}
	return rows;
}

export function selectBranches(rows: RawRefRow[]): BranchEntry[] {
	const locals = rows.filter((row) => row.fullName.startsWith(LOCAL_PREFIX));
	const localNames = new Set(locals.map((row) => row.name));

	const branches: BranchEntry[] = locals.map((row) => ({
		name: row.name,
		kind: "local",
		current: row.current,
		upstream: row.upstream,
		head: row.head,
	}));

	for (const row of rows) {
		if (!row.fullName.startsWith(REMOTE_PREFIX)) continue;
		if (row.symbolicTarget) continue;
		const separator = row.name.indexOf("/");
		if (separator === -1) continue;
		const localName = row.name.slice(separator + 1);
		if (localName.length === 0 || localNames.has(localName)) continue;
		branches.push({
			name: row.name,
			kind: "remote",
			current: false,
			upstream: null,
			head: row.head,
		});
	}

	return branches;
}

export function isKnownBranch(branches: BranchEntry[], name: string): boolean {
	return branches.some((branch) => branch.name === name);
}

export function switchArgs(branch: BranchEntry): string[] {
	return branch.kind === "remote"
		? ["switch", "--track", branch.name]
		: ["switch", "--", branch.name];
}

export function localNameFor(branch: BranchEntry): string {
	if (branch.kind === "local") return branch.name;
	const separator = branch.name.indexOf("/");
	return separator === -1 ? branch.name : branch.name.slice(separator + 1);
}
