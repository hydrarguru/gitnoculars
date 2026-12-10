import { basename } from "node:path";
import type { ErrorCode, Result } from "./types";

export function normalizeTopLevel(
	input: string,
	platform: NodeJS.Platform = process.platform,
): string {
	let path = input.trim().replace(/\r$/, "");
	if (platform === "win32") path = path.replace(/\\/g, "/");
	if (path.length > 1 && /[\\/]$/.test(path) && !/^[A-Za-z]:\/$/.test(path)) {
		path = path.replace(/[\\/]+$/, "");
	}
	return path;
}

export function sameRepoPath(
	a: string,
	b: string,
	platform: NodeJS.Platform = process.platform,
): boolean {
	const left = normalizeTopLevel(a, platform);
	const right = normalizeTopLevel(b, platform);
	if (platform === "linux") return left === right;
	return left.toLowerCase() === right.toLowerCase();
}

export function repoName(path: string, platform: NodeJS.Platform = process.platform): string {
	return basename(normalizeTopLevel(path, platform));
}

export function ok<T>(value: T): Result<T> {
	return { ok: true, value };
}

export function fail(code: ErrorCode, message: string): Result<never> {
	return { ok: false, error: { code, message } };
}
