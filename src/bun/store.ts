import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fail, sameRepoPath } from "../shared/paths";
import type { Result } from "../shared/types";

export interface StoredRepo {
	id: string;
	path: string;
	addedAt: string;
	favourite: boolean;
}

interface StoreFile {
	schemaVersion: 1;
	repos: StoredRepo[];
}

const SCHEMA_VERSION = 1;

function isStoredRepo(value: unknown): value is StoredRepo {
	if (typeof value !== "object" || value === null) return false;
	const repo = value as Record<string, unknown>;
	return (
		typeof repo.id === "string" &&
		typeof repo.path === "string" &&
		typeof repo.addedAt === "string" &&
		(repo.favourite === undefined || typeof repo.favourite === "boolean")
	);
}

function isStoreFile(value: unknown): value is StoreFile {
	if (typeof value !== "object" || value === null) return false;
	const file = value as Record<string, unknown>;
	return (
		file.schemaVersion === SCHEMA_VERSION &&
		Array.isArray(file.repos) &&
		file.repos.every(isStoredRepo)
	);
}

function newerSchemaVersion(value: unknown): number | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const version = (value as Record<string, unknown>).schemaVersion;
	if (typeof version !== "number" || !Number.isInteger(version) || version <= SCHEMA_VERSION) {
		return undefined;
	}
	return version;
}

function storeFailure(message: string): Result<never> {
	return fail("store_failed", message);
}

export class RepoStore {
	private queue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly filePath: string,
		readonly platform: NodeJS.Platform = process.platform,
	) {}

	async list(): Promise<Result<StoredRepo[]>> {
		let raw: string;
		try {
			raw = await readFile(this.filePath, "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") {
				return { ok: true, value: [] };
			}
			return storeFailure(`Could not read the repository list: ${(error as Error).message}`);
		}

		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch {
			return storeFailure(
				`The repository list at ${this.filePath} is not valid JSON. Fix or remove it, then restart Gitnoculars.`,
			);
		}

		const newerVersion = newerSchemaVersion(parsed);
		if (newerVersion !== undefined) {
			return storeFailure(
				`The repository list at ${this.filePath} was saved by a newer Gitnoculars (schema version ${newerVersion}; this build supports ${SCHEMA_VERSION}). Update Gitnoculars to use it, or move the file aside to start a fresh list.`,
			);
		}

		if (!isStoreFile(parsed)) {
			return storeFailure(
				`The repository list at ${this.filePath} has an unexpected shape. Fix or remove it, then restart Gitnoculars.`,
			);
		}

		return {
			ok: true,
			value: parsed.repos.map((repo) => ({ ...repo, favourite: repo.favourite === true })),
		};
	}

	private serialize<T>(task: () => Promise<T>): Promise<T> {
		const run = this.queue.then(task, task);
		this.queue = run.catch(() => {});
		return run;
	}

	add(path: string): Promise<Result<StoredRepo>> {
		return this.serialize(() => this.addNow(path));
	}

	remove(id: string): Promise<Result<void>> {
		return this.serialize(() => this.removeNow(id));
	}

	setFavourite(id: string, favourite: boolean): Promise<Result<StoredRepo>> {
		return this.serialize(() => this.setFavouriteNow(id, favourite));
	}

	private async addNow(path: string): Promise<Result<StoredRepo>> {
		const listed = await this.list();
		if (!listed.ok) return listed;

		const duplicate = listed.value.find((repo) => sameRepoPath(repo.path, path, this.platform));
		if (duplicate) {
			return fail("duplicate", `Already tracking ${duplicate.path}.`);
		}

		const repo: StoredRepo = {
			id: crypto.randomUUID(),
			path,
			addedAt: new Date().toISOString(),
			favourite: false,
		};

		const saved = await this.write([...listed.value, repo]);
		if (!saved.ok) return saved;
		return { ok: true, value: repo };
	}

	private async removeNow(id: string): Promise<Result<void>> {
		const listed = await this.list();
		if (!listed.ok) return listed;

		const remaining = listed.value.filter((repo) => repo.id !== id);
		if (remaining.length === listed.value.length) {
			return fail("unknown_repo", `No repository with id "${id}".`);
		}

		const saved = await this.write(remaining);
		if (!saved.ok) return saved;
		return { ok: true, value: undefined };
	}

	private async setFavouriteNow(id: string, favourite: boolean): Promise<Result<StoredRepo>> {
		const listed = await this.list();
		if (!listed.ok) return listed;

		const index = listed.value.findIndex((repo) => repo.id === id);
		const existing = listed.value[index];
		if (existing === undefined) {
			return fail("unknown_repo", `No repository with id "${id}".`);
		}

		const updated: StoredRepo = {
			id: existing.id,
			path: existing.path,
			addedAt: existing.addedAt,
			favourite,
		};
		const repos = [...listed.value];
		repos[index] = updated;

		const saved = await this.write(repos);
		if (!saved.ok) return saved;
		return { ok: true, value: updated };
	}

	private async write(repos: StoredRepo[]): Promise<Result<void>> {
		const contents: StoreFile = { schemaVersion: SCHEMA_VERSION, repos };
		const temporary = `${this.filePath}.${process.pid}.tmp`;
		try {
			await mkdir(dirname(this.filePath), { recursive: true });
			await writeFile(temporary, `${JSON.stringify(contents, null, 2)}\n`, "utf8");
			await rename(temporary, this.filePath);
			return { ok: true, value: undefined };
		} catch (error) {
			return storeFailure(`Could not save the repository list: ${(error as Error).message}`);
		}
	}
}
