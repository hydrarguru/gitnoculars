import type { CommitNode } from "../shared/types";

export const GRAPH_PAGE_SIZE = 50;

const GRAPH_FORMAT = "%H%x00%h%x00%P%x00%an%x00%at%x00%D%x00%s";
const FIELD_COUNT = 7;

export function commitGraphArgs(offset: number, all: boolean): string[] {
	return [
		"log",
		`--max-count=${GRAPH_PAGE_SIZE + 1}`,
		`--skip=${offset}`,
		"--topo-order",
		"--no-color",
		"-z",
		`--format=${GRAPH_FORMAT}`,
		all ? "--all" : "HEAD",
	];
}

export function parseGraphLog(output: string): CommitNode[] {
	const fields = output.split("\0");
	const commits: CommitNode[] = [];

	for (let index = 0; index + FIELD_COUNT <= fields.length; index += FIELD_COUNT) {
		const hash = fields[index];
		const shortHash = fields[index + 1];
		if (hash === undefined || shortHash === undefined || hash.length === 0) break;

		const seconds = Number(fields[index + 4]);
		commits.push({
			hash,
			shortHash,
			parents: splitList(fields[index + 2], " "),
			author: fields[index + 3] ?? "",
			committedAt: Number.isFinite(seconds) ? seconds * 1000 : 0,
			refs: splitList(fields[index + 5], ", "),
			subject: fields[index + 6] ?? "",
		});
	}

	return commits;
}

function splitList(value: string | undefined, separator: string): string[] {
	if (value === undefined || value.length === 0) return [];
	return value.split(separator).filter((item) => item.length > 0);
}
