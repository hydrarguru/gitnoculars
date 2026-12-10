import { describe, expect, test } from "bun:test";
import { normalizeTopLevel, repoName, sameRepoPath } from "../../src/shared/paths";

describe("normalizeTopLevel", () => {
	test("strips a trailing separator", () => {
		expect(normalizeTopLevel("/Users/me/repo/", "darwin")).toBe("/Users/me/repo");
	});

	test("uses forward slashes for Windows paths", () => {
		expect(normalizeTopLevel("C:\\Users\\me\\repo\\", "win32")).toBe("C:/Users/me/repo");
	});

	test("keeps a filesystem root intact", () => {
		expect(normalizeTopLevel("/", "linux")).toBe("/");
		expect(normalizeTopLevel("C:/", "win32")).toBe("C:/");
	});
});

describe("sameRepoPath", () => {
	test("ignores case on macOS", () => {
		expect(sameRepoPath("/Users/me/Repo", "/Users/me/repo", "darwin")).toBe(true);
	});

	test("ignores case on Windows and normalizes separators", () => {
		expect(sameRepoPath("C:\\Repo", "c:/repo", "win32")).toBe(true);
	});

	test("is case sensitive on Linux", () => {
		expect(sameRepoPath("/home/me/Repo", "/home/me/repo", "linux")).toBe(false);
	});
});

describe("repoName", () => {
	test("uses the final path segment", () => {
		expect(repoName("/Users/me/work/gitnoculars")).toBe("gitnoculars");
		expect(repoName("C:\\work\\gitnoculars", "win32")).toBe("gitnoculars");
	});
});
