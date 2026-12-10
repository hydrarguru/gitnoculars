import { existsSync } from "node:fs";
import { homedir } from "node:os";

export interface EditorCommand {
	command: string;
	args: string[];
}

const PATH_EDITORS = ["code", "cursor", "windsurf", "zed", "subl", "codium", "idea", "webstorm"];

const MAC_APP_EDITORS = [
	"Visual Studio Code",
	"Cursor",
	"Windsurf",
	"Zed",
	"Sublime Text",
	"WebStorm",
	"IntelliJ IDEA",
];

type Which = (command: string) => string | null;
type Exists = (path: string) => boolean;

function pathCandidates(editor: string, platform: NodeJS.Platform): string[] {
	if (platform !== "win32") return [editor];
	return [`${editor}.exe`, `${editor}.cmd`, `${editor}.bat`, editor];
}

export function resolveEditor(
	env: Record<string, string | undefined> = process.env,
	platform: NodeJS.Platform = process.platform,
	which: Which = (command) => Bun.which(command),
	exists: Exists = existsSync,
	home = homedir(),
): EditorCommand | null {
	const override = env.GITNOCULARS_EDITOR?.trim();
	if (override) return { command: override, args: [] };

	for (const editor of PATH_EDITORS) {
		for (const candidate of pathCandidates(editor, platform)) {
			const path = which(candidate);
			if (path) return { command: path, args: [] };
		}
	}

	if (platform === "darwin") {
		const userApplications = `${home.replace(/\/+$/, "")}/Applications`;
		for (const app of MAC_APP_EDITORS) {
			for (const root of ["/Applications", userApplications]) {
				const bundle = `${root}/${app}.app`;
				if (exists(bundle)) return { command: "open", args: ["-a", bundle] };
			}
		}
	}

	return null;
}

export interface EditorLaunch {
	command: string;
	args: string[];
	windowsVerbatimArguments: boolean;
}

function quoteWindows(value: string): string {
	return `"${value.split('"').join('""')}"`;
}

export function editorLaunch(
	editor: EditorCommand,
	path: string,
	platform: NodeJS.Platform = process.platform,
): EditorLaunch {
	if (platform === "win32" && /\.(cmd|bat)$/i.test(editor.command)) {
		const command = [editor.command, ...editor.args, path].map(quoteWindows).join(" ");
		return {
			command: "cmd.exe",
			args: ["/d", "/s", "/c", `"${command}"`],
			windowsVerbatimArguments: true,
		};
	}

	return {
		command: editor.command,
		args: [...editor.args, path],
		windowsVerbatimArguments: false,
	};
}
