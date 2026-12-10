import { describe, expect, test } from "bun:test";
import { editorLaunch, resolveEditor } from "../../src/bun/editor";

describe("resolveEditor", () => {
	test("uses GITNOCULARS_EDITOR before anything else", () => {
		const editor = resolveEditor(
			{ GITNOCULARS_EDITOR: "/opt/editors/zed" },
			"darwin",
			() => "/usr/local/bin/code",
			() => true,
			"/home/me",
		);

		expect(editor).toEqual({ command: "/opt/editors/zed", args: [] });
	});

	test("prefers an installed macOS app bundle", () => {
		const editor = resolveEditor(
			{},
			"darwin",
			() => null,
			(path) => path === "/Applications/Cursor.app",
			"/home/me",
		);

		expect(editor).toEqual({ command: "open", args: ["-a", "/Applications/Cursor.app"] });
	});

	test("falls back to editors on PATH elsewhere", () => {
		const editor = resolveEditor(
			{},
			"linux",
			(command) => (command === "zed" ? "/usr/bin/zed" : null),
			() => false,
			"/home/me",
		);

		expect(editor).toEqual({ command: "/usr/bin/zed", args: [] });
	});

	test("returns null when no editor is installed", () => {
		expect(
			resolveEditor(
				{},
				"linux",
				() => null,
				() => false,
				"/home/me",
			),
		).toBeNull();
	});

	test("finds Windows editor executables by extension", () => {
		const editor = resolveEditor(
			{},
			"win32",
			(command) =>
				command === "cursor.exe" || command === "cursor.cmd"
					? `C:\\Users\\me\\bin\\${command}`
					: null,
			() => false,
			"C:\\Users\\me",
		);

		expect(editor).toEqual({
			command: "C:\\Users\\me\\bin\\cursor.exe",
			args: [],
		});
	});
});

describe("editorLaunch", () => {
	test("passes the repo path to the editor directly", () => {
		expect(editorLaunch({ command: "/usr/bin/zed", args: [] }, "/work/repo", "linux")).toEqual({
			command: "/usr/bin/zed",
			args: ["/work/repo"],
			windowsVerbatimArguments: false,
		});
	});

	test("routes Windows .cmd shims through cmd.exe", () => {
		expect(
			editorLaunch(
				{ command: "C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd", args: [] },
				"C:\\work repo",
				"win32",
			),
		).toEqual({
			command: "cmd.exe",
			args: [
				"/d",
				"/s",
				"/c",
				'""C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd" "C:\\work repo""',
			],
			windowsVerbatimArguments: true,
		});
	});
});
