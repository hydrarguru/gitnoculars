export function submoduleStatusArgs(): string[] {
	return ["submodule", "status", "--cached"];
}

export interface ParsedSubmodule {
	path: string;
	commit: string;
	initialized: boolean;
	outOfSync: boolean;
}

const ENTRY = /^([ +\-U])([0-9a-f]{7,64}) (.+)$/;

export function parseSubmoduleStatus(output: string): ParsedSubmodule[] {
	const entries: ParsedSubmodule[] = [];
	for (const line of output.split(/\r?\n/)) {
		const match = ENTRY.exec(line);
		if (!match) continue;

		const path = (match[3] ?? "").replace(/ \([^()]*\)$/, "");
		if (path.length === 0) continue;

		entries.push({
			path,
			commit: match[2] ?? "",
			initialized: match[1] !== "-",
			outOfSync: match[1] === "+" || match[1] === "U",
		});
	}
	return entries;
}
