import { describe, expect, test } from "bun:test";
import type { PreferenceStorage } from "../../src/mainview/preferences";
import {
	parseAutoFetch,
	parseButtonStyle,
	parseLastRepoId,
	parseSortMode,
	parseViewMode,
	readAutoFetch,
	readButtonStyle,
	readLastRepoId,
	readSortMode,
	readViewMode,
	writeAutoFetch,
	writeButtonStyle,
	writeLastRepoId,
	writeSortMode,
	writeViewMode,
} from "../../src/mainview/preferences";

const VIEW_KEY = "gitnoculars.view";
const SORT_KEY = "gitnoculars.sort";
const LAST_REPO_KEY = "gitnoculars.lastRepo";
const AUTO_FETCH_KEY = "gitnoculars.autoFetch";

function makeStorage(values: Record<string, string> = {}) {
	const entries = new Map(Object.entries(values));
	const storage: PreferenceStorage & { raw: Map<string, string> } = {
		raw: entries,
		getItem: (key) => entries.get(key) ?? null,
		setItem: (key, value) => {
			entries.set(key, value);
		},
		removeItem: (key) => {
			entries.delete(key);
		},
	};
	return storage;
}

function brokenStorage(): PreferenceStorage {
	const fail = (): never => {
		throw new Error("storage unavailable");
	};
	return { getItem: fail, setItem: fail, removeItem: fail };
}

describe("parse helpers", () => {
	test("unknown or missing view modes fall back to list", () => {
		expect(parseViewMode(null)).toBe("list");
		expect(parseViewMode("")).toBe("list");
		expect(parseViewMode("wide")).toBe("list");
	});

	test("known view modes are kept", () => {
		expect(parseViewMode("list")).toBe("list");
		expect(parseViewMode("grid")).toBe("grid");
	});

	test("unknown or missing sort modes fall back to name", () => {
		expect(parseSortMode(null)).toBe("name");
		expect(parseSortMode("")).toBe("name");
		expect(parseSortMode("size")).toBe("name");
	});

	test("known sort modes are kept", () => {
		expect(parseSortMode("name")).toBe("name");
		expect(parseSortMode("attention")).toBe("attention");
	});

	test("a blank last repo id is no repository", () => {
		expect(parseLastRepoId(null)).toBeNull();
		expect(parseLastRepoId("")).toBeNull();
		expect(parseLastRepoId("repo-1")).toBe("repo-1");
	});

	test("auto-fetch is on only for the stored on value", () => {
		expect(parseAutoFetch(null)).toBe(false);
		expect(parseAutoFetch("")).toBe(false);
		expect(parseAutoFetch("off")).toBe(false);
		expect(parseAutoFetch("1")).toBe(false);
		expect(parseAutoFetch("on")).toBe(true);
	});
});

describe("reads", () => {
	test("missing values read as defaults", () => {
		const store = makeStorage();
		expect(readViewMode(store)).toBe("list");
		expect(readSortMode(store)).toBe("name");
		expect(readLastRepoId(store)).toBeNull();
		expect(readAutoFetch(store)).toBe(false);
	});

	test("invalid stored values read as defaults", () => {
		const store = makeStorage({
			[VIEW_KEY]: "wide",
			[SORT_KEY]: "size",
			[LAST_REPO_KEY]: "",
			[AUTO_FETCH_KEY]: "yes",
		});
		expect(readViewMode(store)).toBe("list");
		expect(readSortMode(store)).toBe("name");
		expect(readLastRepoId(store)).toBeNull();
		expect(readAutoFetch(store)).toBe(false);
	});

	test("valid stored values read back", () => {
		const store = makeStorage({
			[VIEW_KEY]: "grid",
			[SORT_KEY]: "attention",
			[LAST_REPO_KEY]: "repo-1",
			[AUTO_FETCH_KEY]: "on",
		});
		expect(readViewMode(store)).toBe("grid");
		expect(readSortMode(store)).toBe("attention");
		expect(readLastRepoId(store)).toBe("repo-1");
		expect(readAutoFetch(store)).toBe(true);
	});

	test("a throwing storage API still yields defaults", () => {
		const store = brokenStorage();
		expect(readViewMode(store)).toBe("list");
		expect(readSortMode(store)).toBe("name");
		expect(readLastRepoId(store)).toBeNull();
		expect(readAutoFetch(store)).toBe(false);
	});

	test("an unavailable storage still yields defaults", () => {
		expect(readViewMode(null)).toBe("list");
		expect(readSortMode(null)).toBe("name");
		expect(readLastRepoId(null)).toBeNull();
		expect(readAutoFetch(null)).toBe(false);
	});
});

describe("writes", () => {
	test("round-trips values through storage", () => {
		const store = makeStorage();
		writeViewMode("grid", store);
		writeSortMode("attention", store);
		writeLastRepoId("repo-1", store);
		writeAutoFetch(true, store);

		expect(store.getItem(VIEW_KEY)).toBe("grid");
		expect(store.getItem(SORT_KEY)).toBe("attention");
		expect(store.getItem(LAST_REPO_KEY)).toBe("repo-1");
		expect(store.getItem(AUTO_FETCH_KEY)).toBe("on");
		expect(readViewMode(store)).toBe("grid");
		expect(readSortMode(store)).toBe("attention");
		expect(readLastRepoId(store)).toBe("repo-1");
		expect(readAutoFetch(store)).toBe(true);
	});

	test("turning auto-fetch off overwrites the stored value", () => {
		const store = makeStorage({ [AUTO_FETCH_KEY]: "on" });
		writeAutoFetch(false, store);

		expect(store.getItem(AUTO_FETCH_KEY)).toBe("off");
		expect(readAutoFetch(store)).toBe(false);
	});

	test("clearing the last repo removes the stored value", () => {
		const store = makeStorage({ [LAST_REPO_KEY]: "repo-1" });
		writeLastRepoId(null, store);

		expect(store.getItem(LAST_REPO_KEY)).toBeNull();
		expect(readLastRepoId(store)).toBeNull();
	});

	test("writes to a throwing storage API do not throw", () => {
		const store = brokenStorage();
		expect(() => writeViewMode("grid", store)).not.toThrow();
		expect(() => writeSortMode("attention", store)).not.toThrow();
		expect(() => writeLastRepoId("repo-1", store)).not.toThrow();
		expect(() => writeLastRepoId(null, store)).not.toThrow();
		expect(() => writeAutoFetch(true, store)).not.toThrow();
	});

	test("writes to an unavailable storage do not throw", () => {
		expect(() => writeViewMode("grid", null)).not.toThrow();
		expect(() => writeSortMode("attention", null)).not.toThrow();
		expect(() => writeLastRepoId("repo-1", null)).not.toThrow();
		expect(() => writeLastRepoId(null, null)).not.toThrow();
		expect(() => writeAutoFetch(true, null)).not.toThrow();
	});

	test("unknown or missing button styles fall back to icon and text", () => {
		expect(parseButtonStyle(null)).toBe("icon-text");
		expect(parseButtonStyle("huge")).toBe("icon-text");
	});

	test("the icon-only button style round-trips through storage", () => {
		const store = makeStorage();
		writeButtonStyle("icon", store);
		expect(readButtonStyle(store)).toBe("icon");
		writeButtonStyle("icon-text", store);
		expect(readButtonStyle(store)).toBe("icon-text");
	});

	test("button style writes to a broken storage do not throw", () => {
		expect(() => writeButtonStyle("icon", brokenStorage())).not.toThrow();
	});
});
