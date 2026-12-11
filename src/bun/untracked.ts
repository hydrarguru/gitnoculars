import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, resolve, sep } from "node:path";
import { fail } from "../shared/paths";
import type { ChangedFile, DiffResult, Result } from "../shared/types";
import { trimToLastLine } from "./diff";
import { MAX_DIFF_BYTES } from "./git";

const BINARY_SNIFF_BYTES = 8 * 1024;
const DECODER = new TextDecoder("utf-8");

export function findUntrackedEntry(
	files: readonly ChangedFile[],
	path: string,
): ChangedFile | null {
	for (const file of files) {
		if (file.kind === "untracked" && file.path === path) return file;
	}
	return null;
}

function inside(root: string, target: string): boolean {
	const base = root.endsWith(sep) ? root : root + sep;
	return target.startsWith(base);
}

function quoteGitPath(path: string): string {
	if (!/[^\x21-\x7e]|["\\]/.test(path)) return path;
	return `"${path.replace(/[\\"]/g, "\\$&")}"`;
}

function addedLines(content: string): string[] {
	if (content === "") return [];
	const lines = content.split("\n");
	if (lines[lines.length - 1] === "") lines.pop();
	return lines.map((line) => `+${line}`);
}

function newFilePatch(relativePath: string, content: string): string {
	const header = `diff --git ${quoteGitPath(`a/${relativePath}`)} ${quoteGitPath(`b/${relativePath}`)}\n`;
	const files = `new file mode 100644\n--- /dev/null\n+++ ${quoteGitPath(`b/${relativePath}`)}\n`;
	const lines = addedLines(content);
	if (lines.length === 0) return header + files;
	return `${header}${files}@@ -0,0 +1,${lines.length} @@\n${lines.join("\n")}\n`;
}

async function readText(
	target: string,
	relativePath: string,
): Promise<Result<{ text: string; truncated: boolean }>> {
	let buffer = Buffer.alloc(0);
	let truncated = false;
	try {
		const handle = await open(target, "r");
		try {
			const { size } = await handle.stat();
			truncated = size > MAX_DIFF_BYTES;
			const readSize = Math.min(size, MAX_DIFF_BYTES);
			buffer = Buffer.alloc(readSize);
			let offset = 0;
			while (offset < readSize) {
				const { bytesRead } = await handle.read(buffer, offset, readSize - offset, offset);
				if (bytesRead === 0) break;
				offset += bytesRead;
			}
			buffer = buffer.subarray(0, offset);
		} finally {
			await handle.close();
		}
	} catch {
		return fail("diff_failed", `Could not read "${relativePath}".`);
	}

	if (buffer.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
		return fail("diff_failed", `"${relativePath}" is a binary file, so it has no text diff.`);
	}

	const text = DECODER.decode(buffer);
	return { ok: true, value: { text: truncated ? trimToLastLine(text) : text, truncated } };
}

export async function untrackedDiff(
	repoRoot: string,
	relativePath: string,
): Promise<Result<DiffResult>> {
	if (relativePath === "" || isAbsolute(relativePath)) {
		return fail("diff_failed", `"${relativePath}" is not a relative path inside ${repoRoot}.`);
	}

	const root = resolve(repoRoot);
	const target = resolve(root, relativePath);
	if (!inside(root, target)) {
		return fail("diff_failed", `"${relativePath}" is outside ${root}, so it cannot be shown.`);
	}

	let info;
	try {
		info = await lstat(target);
	} catch {
		return fail("diff_failed", `"${relativePath}" is no longer there. Refresh the repository.`);
	}
	if (info.isSymbolicLink()) {
		return fail("diff_failed", `"${relativePath}" is a symbolic link, so it is not followed.`);
	}
	if (info.isDirectory()) {
		return fail(
			"diff_failed",
			`"${relativePath}" is a folder. Untracked folders are not diffed; open it in the editor instead.`,
		);
	}
	if (!info.isFile()) {
		return fail("diff_failed", `"${relativePath}" is not a regular file, so it has no text diff.`);
	}

	let realRoot: string;
	let realTarget: string;
	try {
		[realRoot, realTarget] = await Promise.all([realpath(root), realpath(target)]);
	} catch {
		return fail("diff_failed", `Could not resolve "${relativePath}".`);
	}
	if (!inside(realRoot, realTarget)) {
		return fail(
			"diff_failed",
			`"${relativePath}" resolves outside ${realRoot}, so it cannot be shown.`,
		);
	}

	const read = await readText(realTarget, relativePath);
	if (!read.ok) return read;

	return {
		ok: true,
		value: {
			mode: "working",
			patch: newFilePatch(relativePath, read.value.text),
			truncated: read.value.truncated,
		},
	};
}
