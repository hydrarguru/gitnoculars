import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ChangedFile, ChangeKind, ChangeSummary, SubmoduleFlags } from "../shared/types";

export interface ParsedStatus {
	head: string | null;
	branch: string | null;
	detached: boolean;
	upstream: string | null;
	ahead: number | null;
	behind: number | null;
	changes: ChangeSummary;
	files: ChangedFile[];
}

const EMPTY_SUMMARY: ChangeSummary = {
	staged: 0,
	modified: 0,
	untracked: 0,
	conflicted: 0,
	submodules: 0,
	total: 0,
};

function emptyStatus(): ParsedStatus {
	return {
		head: null,
		branch: null,
		detached: false,
		upstream: null,
		ahead: null,
		behind: null,
		changes: { ...EMPTY_SUMMARY },
		files: [],
	};
}

function summarize(files: ChangedFile[]): ChangeSummary {
	const summary = { ...EMPTY_SUMMARY, total: files.length };
	for (const file of files) {
		if (file.submodule) summary.submodules += 1;
		if (file.kind === "untracked") {
			summary.untracked += 1;
		} else if (file.kind === "conflicted") {
			summary.conflicted += 1;
		} else {
			if (file.indexStatus !== ".") summary.staged += 1;
			if (file.workingStatus !== ".") summary.modified += 1;
		}
	}
	return summary;
}

const TRACKED_ENTRY = /^1 (\S{2}) (\S{4}) \S+ \S+ \S+ \S+ \S+ (.*)$/;
const RENAMED_ENTRY = /^2 (\S{2}) (\S{4}) \S+ \S+ \S+ \S+ \S+ \S+ (.*)$/;
const UNMERGED_ENTRY = /^u (\S{2}) (\S{4}) \S+ \S+ \S+ \S+ \S+ \S+ \S+ (.*)$/;

function submoduleFlags(sub: string): SubmoduleFlags | undefined {
	if (!sub.startsWith("S")) return undefined;
	return {
		commitChanged: sub[1] !== ".",
		modified: sub[2] !== ".",
		untracked: sub[3] !== ".",
	};
}

function trackedFile(xy: string, sub: string, path: string, origPath?: string): ChangedFile {
	const file: ChangedFile = {
		path,
		kind: "tracked",
		indexStatus: xy[0] ?? ".",
		workingStatus: xy[1] ?? ".",
	};
	const flags = submoduleFlags(sub);
	if (flags) file.submodule = flags;
	if (origPath !== undefined) file.origPath = origPath;
	return file;
}

export function parseStatus(output: string): ParsedStatus {
	const status = emptyStatus();
	const nulSeparated = output.includes("\0");
	const records = output.split(nulSeparated ? "\0" : "\n");

	for (let index = 0; index < records.length; index += 1) {
		const raw = records[index] ?? "";
		const record = nulSeparated ? raw : raw.replace(/\r$/, "");
		if (record.length === 0) continue;

		if (record.startsWith("# branch.oid ")) {
			const oid = record.slice("# branch.oid ".length).trim();
			status.head = oid === "(initial)" ? null : oid;
			continue;
		}
		if (record.startsWith("# branch.head ")) {
			const head = record.slice("# branch.head ".length).trim();
			status.detached = head === "(detached)";
			status.branch = status.detached ? null : head;
			continue;
		}
		if (record.startsWith("# branch.upstream ")) {
			status.upstream = record.slice("# branch.upstream ".length).trim() || null;
			continue;
		}
		if (record.startsWith("# branch.ab ")) {
			const match = /^\+(\d+) -(\d+)$/.exec(record.slice("# branch.ab ".length).trim());
			if (match) {
				status.ahead = Number(match[1]);
				status.behind = Number(match[2]);
			}
			continue;
		}
		if (record.startsWith("# ")) continue;

		if (record.startsWith("1 ")) {
			const match = TRACKED_ENTRY.exec(record);
			if (match) status.files.push(trackedFile(match[1] ?? "..", match[2] ?? "", match[3] ?? ""));
			continue;
		}

		if (record.startsWith("2 ")) {
			let entry = record;
			let origPath: string | undefined;
			if (nulSeparated) {
				origPath = records[index + 1];
				index += 1;
			} else if (entry.includes("\t")) {
				const tabIndex = entry.indexOf("\t");
				origPath = entry.slice(tabIndex + 1);
				entry = entry.slice(0, tabIndex);
			}
			const match = RENAMED_ENTRY.exec(entry);
			if (match)
				status.files.push(trackedFile(match[1] ?? "..", match[2] ?? "", match[3] ?? "", origPath));
			continue;
		}

		if (record.startsWith("u ")) {
			const match = UNMERGED_ENTRY.exec(record);
			if (match) {
				const kind: ChangeKind = "conflicted";
				const file: ChangedFile = {
					path: match[3] ?? "",
					kind,
					indexStatus: match[1]?.[0] ?? "U",
					workingStatus: match[1]?.[1] ?? "U",
				};
				const flags = submoduleFlags(match[2] ?? "");
				if (flags) file.submodule = flags;
				status.files.push(file);
			}
			continue;
		}

		if (record.startsWith("? ")) {
			status.files.push({
				path: record.slice(2),
				kind: "untracked",
				indexStatus: "?",
				workingStatus: "?",
			});
		}
	}

	status.changes = summarize(status.files);
	return status;
}

async function gitDirFor(topLevel: string): Promise<string | null> {
	const dotGit = join(topLevel, ".git");
	try {
		const info = await stat(dotGit);
		if (info.isDirectory()) return dotGit;
		if (!info.isFile()) return null;
		const contents = await readFile(dotGit, "utf8");
		const match = /^gitdir:\s*(.+)\s*$/m.exec(contents);
		if (!match?.[1]) return null;
		return resolve(topLevel, match[1]);
	} catch {
		return null;
	}
}

export async function fetchHeadMtimeMs(topLevel: string): Promise<number | null> {
	const gitDir = await gitDirFor(topLevel);
	if (!gitDir) return null;
	try {
		const info = await stat(join(gitDir, "FETCH_HEAD"));
		return info.mtimeMs;
	} catch {
		return null;
	}
}
