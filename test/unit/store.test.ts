import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RepoStore } from "../../src/bun/store";
import { makeTempDir, removeDir } from "../helpers/temp";

let root: string;
let storeFile: string;

beforeEach(async () => {
	root = await makeTempDir("store");
	storeFile = join(root, "data", "repos.json");
});

afterEach(async () => {
	await removeDir(root);
});

describe("RepoStore", () => {
	test("starts empty when the file does not exist", async () => {
		const store = new RepoStore(storeFile, "darwin");
		const listed = await store.list();
		expect(listed).toEqual({ ok: true, value: [] });
	});

	test("persists an added repo and reads it back", async () => {
		const store = new RepoStore(storeFile, "darwin");
		const added = await store.add("/work/one");
		expect(added.ok).toBe(true);

		const listed = await new RepoStore(storeFile, "darwin").list();
		expect(listed.ok).toBe(true);
		if (!listed.ok) return;
		expect(listed.value).toHaveLength(1);
		expect(listed.value[0]?.path).toBe("/work/one");
		expect(typeof listed.value[0]?.id).toBe("string");
	});

	test("rejects a duplicate path regardless of case on macOS", async () => {
		const store = new RepoStore(storeFile, "darwin");
		await store.add("/work/one");

		const duplicate = await store.add("/work/One");
		expect(duplicate).toEqual({
			ok: false,
			error: { code: "duplicate", message: expect.stringContaining("/work/one") },
		});
	});

	test("keeps case-sensitive paths distinct on Linux", async () => {
		const store = new RepoStore(storeFile, "linux");
		await store.add("/work/one");
		const added = await store.add("/work/One");
		expect(added.ok).toBe(true);
	});

	test("removes only the requested repo", async () => {
		const store = new RepoStore(storeFile, "darwin");
		const first = await store.add("/work/one");
		await store.add("/work/two");
		if (!first.ok) throw new Error("fixture add failed");

		const removed = await store.remove(first.value.id);
		expect(removed.ok).toBe(true);

		const listed = await store.list();
		if (!listed.ok) return;
		expect(listed.value.map((repo) => repo.path)).toEqual(["/work/two"]);
	});

	test("reports an unknown id instead of silently ignoring it", async () => {
		const store = new RepoStore(storeFile, "darwin");
		const removed = await store.remove("nope");
		expect(removed).toEqual({
			ok: false,
			error: { code: "unknown_repo", message: expect.stringContaining("nope") },
		});
	});

	test("starts repos as not favourite", async () => {
		const store = new RepoStore(storeFile, "darwin");
		const added = await store.add("/work/one");
		expect(added.ok && added.value.favourite).toBe(false);
	});

	test("marks and clears a favourite", async () => {
		const store = new RepoStore(storeFile, "darwin");
		const added = await store.add("/work/one");
		if (!added.ok) throw new Error("fixture add failed");

		const marked = await store.setFavourite(added.value.id, true);
		expect(marked.ok && marked.value.favourite).toBe(true);

		const listed = await new RepoStore(storeFile, "darwin").list();
		expect(listed.ok && listed.value[0]?.favourite).toBe(true);

		const cleared = await store.setFavourite(added.value.id, false);
		expect(cleared.ok && cleared.value.favourite).toBe(false);
	});

	test("reports an unknown id when favouriting", async () => {
		const store = new RepoStore(storeFile, "darwin");
		const marked = await store.setFavourite("nope", true);
		expect(marked).toEqual({
			ok: false,
			error: { code: "unknown_repo", message: expect.stringContaining("nope") },
		});
	});

	test("loads a repo list written before favourites existed", async () => {
		const { mkdirSync } = await import("node:fs");
		mkdirSync(join(root, "data"), { recursive: true });
		writeFileSync(
			storeFile,
			JSON.stringify({
				schemaVersion: 1,
				repos: [{ id: "old", path: "/work/old", addedAt: "2026-01-01T00:00:00.000Z" }],
			}),
		);

		const listed = await new RepoStore(storeFile, "darwin").list();
		expect(listed.ok && listed.value[0]?.favourite).toBe(false);
	});

	test("does not overwrite a corrupt store file", async () => {
		const { mkdirSync } = await import("node:fs");
		mkdirSync(join(root, "data"), { recursive: true });
		writeFileSync(storeFile, "{not json");

		const store = new RepoStore(storeFile, "darwin");
		const listed = await store.list();
		expect(listed.ok).toBe(false);
		if (listed.ok) return;
		expect(listed.error.code).toBe("store_failed");

		const added = await store.add("/work/one");
		expect(added.ok).toBe(false);
		expect(readFileSync(storeFile, "utf8")).toBe("{not json");
	});

	test("refuses a list saved by a newer Gitnoculars and leaves it untouched", async () => {
		const { mkdirSync } = await import("node:fs");
		mkdirSync(join(root, "data"), { recursive: true });
		const original = JSON.stringify({
			schemaVersion: 2,
			repos: [{ id: "new", path: "/work/new", addedAt: "2026-01-01T00:00:00.000Z" }],
		});
		writeFileSync(storeFile, original);

		const store = new RepoStore(storeFile, "darwin");
		const listed = await store.list();
		expect(listed.ok).toBe(false);
		if (listed.ok) return;
		expect(listed.error.code).toBe("store_failed");
		expect(listed.error.message).toContain("saved by a newer Gitnoculars");
		expect(listed.error.message).toContain("Update Gitnoculars");
		expect(listed.error.message).not.toContain("corrupt");
		expect(listed.error.message).not.toContain("unexpected shape");

		const added = await store.add("/work/one");
		expect(added.ok).toBe(false);
		expect(readFileSync(storeFile, "utf8")).toBe(original);
	});

	test("reports an unexpected shape for a broken v1 file", async () => {
		const { mkdirSync } = await import("node:fs");
		mkdirSync(join(root, "data"), { recursive: true });
		writeFileSync(
			storeFile,
			JSON.stringify({ schemaVersion: 1, repos: [{ id: "one", path: "/work/one" }] }),
		);

		const listed = await new RepoStore(storeFile, "darwin").list();
		expect(listed.ok).toBe(false);
		if (listed.ok) return;
		expect(listed.error.code).toBe("store_failed");
		expect(listed.error.message).toContain("unexpected shape");
		expect(listed.error.message).not.toContain("newer Gitnoculars");
	});

	test("treats a non-integer schema version as an unexpected shape", async () => {
		const { mkdirSync } = await import("node:fs");
		mkdirSync(join(root, "data"), { recursive: true });
		writeFileSync(storeFile, JSON.stringify({ schemaVersion: "2", repos: [] }));

		const listed = await new RepoStore(storeFile, "darwin").list();
		expect(listed.ok).toBe(false);
		if (listed.ok) return;
		expect(listed.error.code).toBe("store_failed");
		expect(listed.error.message).toContain("unexpected shape");
	});

	test("writes valid JSON with a schema version", async () => {
		const store = new RepoStore(storeFile, "darwin");
		await store.add("/work/one");

		const parsed = JSON.parse(readFileSync(storeFile, "utf8"));
		expect(parsed.schemaVersion).toBe(1);
		expect(parsed.repos).toHaveLength(1);
	});
});

describe("RepoStore concurrent writes", () => {
	test("keeps every removal when removes overlap", async () => {
		const store = new RepoStore(storeFile, "darwin");
		const ids: string[] = [];
		for (const path of ["/work/a", "/work/b", "/work/c"]) {
			const added = await store.add(path);
			if (added.ok) ids.push(added.value.id);
		}

		await Promise.all([store.remove(ids[0] as string), store.remove(ids[1] as string)]);

		const listed = await store.list();
		expect(listed.ok && listed.value.map((repo) => repo.path)).toEqual(["/work/c"]);
	});
});
