import type { DiffMode } from "../shared/types";

const COMMON = ["--no-color", "--no-ext-diff"];

export function diffArgs(mode: DiffMode): string[] {
	switch (mode) {
		case "working":
			return ["diff", ...COMMON];
		case "staged":
			return ["diff", "--cached", ...COMMON];
		case "incoming":
			return ["diff", ...COMMON, "HEAD...@{upstream}"];
		case "outgoing":
			return ["diff", ...COMMON, "@{upstream}...HEAD"];
	}
}

export const DIFF_MODES: readonly DiffMode[] = ["working", "staged", "incoming", "outgoing"];

export function isDiffMode(value: unknown): value is DiffMode {
	return typeof value === "string" && (DIFF_MODES as readonly string[]).includes(value);
}

export function trimToLastLine(text: string): string {
	return text.slice(0, text.lastIndexOf("\n") + 1);
}
