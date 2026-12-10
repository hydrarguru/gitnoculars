import type { CommitEntry } from "../shared/types";

export const COMMIT_PAGE_SIZE = 50;

const LOG_FORMAT = "%H%x00%h%x00%an%x00%at%x00%s";
const FIELD_COUNT = 5;

export function commitLogArgs(offset: number): string[] {
	return [
		"log",
		`--max-count=${COMMIT_PAGE_SIZE + 1}`,
		`--skip=${offset}`,
		"--no-color",
		"-z",
		`--format=${LOG_FORMAT}`,
		"HEAD",
	];
}

export function parseLog(output: string): CommitEntry[] {
	const fields = output.split("\0");
	const commits: CommitEntry[] = [];

	for (let index = 0; index + FIELD_COUNT <= fields.length; index += FIELD_COUNT) {
		const hash = fields[index];
		const shortHash = fields[index + 1];
		if (hash === undefined || shortHash === undefined || hash.length === 0) break;

		const seconds = Number(fields[index + 3]);
		commits.push({
			hash,
			shortHash,
			subject: fields[index + 4] ?? "",
			author: fields[index + 2] ?? "",
			committedAt: Number.isFinite(seconds) ? seconds * 1000 : 0,
		});
	}

	return commits;
}
