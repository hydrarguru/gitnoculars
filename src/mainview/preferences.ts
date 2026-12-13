import type { RepoId } from "../shared/types";
import type { SortMode } from "./format";

export type ViewMode = "list" | "grid";
export type ButtonStyle = "icon-text" | "icon";

export interface PreferenceStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

const VIEW_KEY = "gitnoculars.view";
const SORT_KEY = "gitnoculars.sort";
const LAST_REPO_KEY = "gitnoculars.lastRepo";
const AUTO_FETCH_KEY = "gitnoculars.autoFetch";
const BUTTON_STYLE_KEY = "gitnoculars.buttonStyle";

export function parseViewMode(value: string | null): ViewMode {
	return value === "grid" ? "grid" : "list";
}

export function parseSortMode(value: string | null): SortMode {
	return value === "attention" ? "attention" : "name";
}

export function parseLastRepoId(value: string | null): RepoId | null {
	return value === null || value === "" ? null : value;
}

export function parseButtonStyle(value: string | null): ButtonStyle {
	return value === "icon" ? "icon" : "icon-text";
}

export function parseAutoFetch(value: string | null): boolean {
	return value === "on";
}

function defaultStorage(): PreferenceStorage | null {
	try {
		return globalThis.localStorage;
	} catch {
		return null;
	}
}

function readItem(store: PreferenceStorage | null, key: string): string | null {
	if (store === null) return null;
	try {
		return store.getItem(key);
	} catch {
		// Storage can be blocked in privacy modes; preferences are best effort.
		return null;
	}
}

function writeItem(store: PreferenceStorage | null, key: string, value: string): void {
	if (store === null) return;
	try {
		store.setItem(key, value);
	} catch {
		// A full or blocked storage must never break the screen.
	}
}

function removeItem(store: PreferenceStorage | null, key: string): void {
	if (store === null) return;
	try {
		store.removeItem(key);
	} catch {
		// A full or blocked storage must never break the screen.
	}
}

export function readViewMode(store: PreferenceStorage | null = defaultStorage()): ViewMode {
	return parseViewMode(readItem(store, VIEW_KEY));
}

export function writeViewMode(
	mode: ViewMode,
	store: PreferenceStorage | null = defaultStorage(),
): void {
	writeItem(store, VIEW_KEY, mode);
}

export function readSortMode(store: PreferenceStorage | null = defaultStorage()): SortMode {
	return parseSortMode(readItem(store, SORT_KEY));
}

export function writeSortMode(
	mode: SortMode,
	store: PreferenceStorage | null = defaultStorage(),
): void {
	writeItem(store, SORT_KEY, mode);
}

export function readLastRepoId(store: PreferenceStorage | null = defaultStorage()): RepoId | null {
	return parseLastRepoId(readItem(store, LAST_REPO_KEY));
}

export function readAutoFetch(store: PreferenceStorage | null = defaultStorage()): boolean {
	return parseAutoFetch(readItem(store, AUTO_FETCH_KEY));
}

export function writeAutoFetch(
	enabled: boolean,
	store: PreferenceStorage | null = defaultStorage(),
): void {
	writeItem(store, AUTO_FETCH_KEY, enabled ? "on" : "off");
}

export function writeLastRepoId(
	id: RepoId | null,
	store: PreferenceStorage | null = defaultStorage(),
): void {
	if (id === null || id === "") {
		removeItem(store, LAST_REPO_KEY);
		return;
	}
	writeItem(store, LAST_REPO_KEY, id);
}

export function readButtonStyle(store: PreferenceStorage | null = defaultStorage()): ButtonStyle {
	return parseButtonStyle(readItem(store, BUTTON_STYLE_KEY));
}

export function writeButtonStyle(
	style: ButtonStyle,
	store: PreferenceStorage | null = defaultStorage(),
): void {
	writeItem(store, BUTTON_STYLE_KEY, style);
}
