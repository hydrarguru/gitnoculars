import { describe, expect, test } from "bun:test";
import { commitWebUrl, remoteWebUrl } from "../../src/bun/remote";

const HASH = "a".repeat(40);

describe("commitWebUrl", () => {
	test("builds a GitHub commit URL from https and scp remotes", () => {
		expect(commitWebUrl("https://github.com/owner/repo.git", HASH)).toBe(
			`https://github.com/owner/repo/commit/${HASH}`,
		);
		expect(commitWebUrl("git@github.com:owner/repo.git", HASH)).toBe(
			`https://github.com/owner/repo/commit/${HASH}`,
		);
		expect(commitWebUrl("ssh://git@github.com/owner/repo.git", HASH)).toBe(
			`https://github.com/owner/repo/commit/${HASH}`,
		);
	});

	test("uses the GitLab, Bitbucket, and Gitea commit paths", () => {
		expect(commitWebUrl("https://gitlab.com/group/repo.git", HASH)).toBe(
			`https://gitlab.com/group/repo/-/commit/${HASH}`,
		);
		expect(commitWebUrl("git@gitlab.example.com:group/repo.git", HASH)).toBe(
			`https://gitlab.example.com/group/repo/-/commit/${HASH}`,
		);
		expect(commitWebUrl("https://bitbucket.org/owner/repo.git", HASH)).toBe(
			`https://bitbucket.org/owner/repo/commits/${HASH}`,
		);
		expect(commitWebUrl("https://codeberg.org/owner/repo.git", HASH)).toBe(
			`https://codeberg.org/owner/repo/commit/${HASH}`,
		);
	});

	test("keeps an explicit https port and drops an ssh port", () => {
		expect(commitWebUrl("https://git.example.com:8443/owner/repo.git", HASH)).toBe(
			`https://git.example.com:8443/owner/repo/commit/${HASH}`,
		);
		expect(commitWebUrl("ssh://git@git.example.com:2222/owner/repo.git", HASH)).toBe(
			`https://git.example.com/owner/repo/commit/${HASH}`,
		);
	});

	test("returns null when there is no web remote", () => {
		expect(commitWebUrl(null, HASH)).toBeNull();
		expect(commitWebUrl("", HASH)).toBeNull();
		expect(commitWebUrl("/tmp/remote.git", HASH)).toBeNull();
		expect(commitWebUrl("C:\\repos\\remote.git", HASH)).toBeNull();
		expect(commitWebUrl("file:///tmp/remote.git", HASH)).toBeNull();
	});
});

describe("remoteWebUrl", () => {
	test("builds the repository URL from https and scp remotes", () => {
		expect(remoteWebUrl("https://github.com/owner/repo.git")).toBe("https://github.com/owner/repo");
		expect(remoteWebUrl("git@github.com:owner/repo.git")).toBe("https://github.com/owner/repo");
		expect(remoteWebUrl("ssh://git@git.example.com:2222/owner/repo.git")).toBe(
			"https://git.example.com/owner/repo",
		);
		expect(remoteWebUrl("https://git.example.com:8443/owner/repo.git")).toBe(
			"https://git.example.com:8443/owner/repo",
		);
	});

	test("returns null when there is no web remote", () => {
		expect(remoteWebUrl(null)).toBeNull();
		expect(remoteWebUrl("")).toBeNull();
		expect(remoteWebUrl("/tmp/remote.git")).toBeNull();
		expect(remoteWebUrl("C:\\repos\\remote.git")).toBeNull();
		expect(remoteWebUrl("file:///tmp/remote.git")).toBeNull();
	});
});
