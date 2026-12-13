import { Updater, Utils, defineElectrobunRPC } from "electrobun/main";
import type { AppEnvironment, AppRPC, OpenTarget, Result, UpdateCheck } from "../shared/types";
import { fail } from "../shared/paths";
import { editorLaunch, resolveEditor } from "./editor";
import type { GitnocularsService } from "./service";

export interface RpcContext {
	service: GitnocularsService;
	environment: AppEnvironment;
}

async function openExternalResult(url: Result<string>): Promise<Result<void>> {
	if (!url.ok) return url;
	if (!Utils.openExternal(url.value)) {
		return fail("open_failed", `Could not open ${url.value} in the default browser.`);
	}
	return { ok: true, value: undefined };
}

const NO_EDITOR =
	"No code editor was found. Install VS Code, Cursor, or Zed, or launch Gitnoculars from a terminal with GITNOCULARS_EDITOR set to your editor's executable.";

function openInEditor(path: string): Result<void> {
	const editor = resolveEditor();
	if (editor === null) return fail("open_failed", NO_EDITOR);

	try {
		const launch = editorLaunch(editor, path);
		Bun.spawn([launch.command, ...launch.args], {
			windowsVerbatimArguments: launch.windowsVerbatimArguments,
			stdin: "ignore",
			stdout: "ignore",
			stderr: "ignore",
		}).unref();
		return { ok: true, value: undefined };
	} catch (error) {
		return fail("open_failed", `Could not open ${path} in the editor: ${(error as Error).message}`);
	}
}

async function openRepo(
	service: GitnocularsService,
	id: string,
	target: OpenTarget,
): Promise<Result<void>> {
	const path = await service.repoPath(id);
	if (!path.ok) return path;

	if (target === "fileManager") {
		Utils.showItemInFolder(path.value);
		return { ok: true, value: undefined };
	}
	if (target === "editor") return openInEditor(path.value);
	return fail("open_failed", `Unknown open target "${String(target)}".`);
}

async function checkForUpdate(): Promise<Result<UpdateCheck>> {
	try {
		const checked = await Updater.checkForUpdate();
		if (checked.updateAvailable && !checked.updateReady) {
			await Updater.downloadUpdate();
		}

		const info = Updater.updateInfo();
		return {
			ok: true,
			value: {
				currentVersion: await Updater.localInfo.version(),
				version: info.version,
				updateAvailable: info.updateAvailable,
				updateReady: info.updateReady,
			},
		};
	} catch (error) {
		return fail("update_failed", `Could not check for updates: ${(error as Error).message}`);
	}
}

export function createAppRpc({ service, environment }: RpcContext) {
	return defineElectrobunRPC<AppRPC, "bun">("bun", {
		maxRequestTime: 10 * 60 * 1000,
		handlers: {
			requests: {
				getEnvironment: (): Result<AppEnvironment> => ({ ok: true, value: environment }),

				pickRepoFolder: async (): Promise<Result<string[]>> => {
					try {
						const paths = await Utils.openFileDialog({
							startingFolder: Utils.paths.home,
							canChooseFiles: false,
							canChooseDirectory: true,
							allowsMultipleSelection: true,
						});
						return { ok: true, value: paths };
					} catch (error) {
						return fail(
							"dialog_failed",
							`Could not open the folder picker: ${(error as Error).message}`,
						);
					}
				},

				addRepo: ({ path }) => service.addRepo(path),
				removeRepo: ({ id }) => service.removeRepo(id),
				setFavourite: ({ id, favourite }) => service.setFavourite(id, favourite),
				openRepo: ({ id, target }) => openRepo(service, id, target),
				checkForUpdate: async (): Promise<Result<UpdateCheck>> => {
					if (!environment.canUpdate) {
						return fail("update_failed", "Updates are disabled in development builds.");
					}
					return checkForUpdate();
				},
				applyUpdate: async (): Promise<Result<void>> => {
					if (!environment.canUpdate) {
						return fail("update_failed", "Updates are disabled in development builds.");
					}
					try {
						await Updater.applyUpdate();
						return { ok: true, value: undefined };
					} catch (error) {
						return fail(
							"update_failed",
							`Could not install the update: ${(error as Error).message}`,
						);
					}
				},
				listRepos: () => service.listRepos(),
				getStatus: ({ id }) => service.getStatus(id),
				fetchRepo: ({ id }) => service.fetchRepo(id),
				fetchAll: () => service.fetchAll(),
				listBranches: ({ id }) => service.listBranches(id),
				getSubmodules: ({ id }) => service.getSubmodules(id),
				stageFile: ({ id, path }) => service.stageFile(id, path),
				stageAll: ({ id }) => service.stageAll(id),
				unstageFile: ({ id, path }) => service.unstageFile(id, path),
				commitStaged: ({ id, message }) => service.commitStaged(id, message),
				pullRepo: ({ id }) => service.pullRepo(id),
				pushRepo: ({ id }) => service.pushRepo(id),
				stashPush: ({ id, message }) => service.stashPush(id, message),
				updateSubmodules: ({ id }) => service.updateSubmodules(id),
				getCommitGraph: ({ id, offset, all }) => service.getCommitGraph(id, offset, all),
				getCommitDiff: ({ id, hash }) => service.getCommitDiff(id, hash),
				openCommit: async ({ id, hash }): Promise<Result<void>> =>
					openExternalResult(await service.getCommitUrl(id, hash)),
				openRemote: async ({ id }): Promise<Result<void>> =>
					openExternalResult(await service.getRemoteUrl(id)),
				switchBranch: ({ id, branch }) => service.switchBranch(id, branch),
				getDiff: ({ id, mode }) => service.getDiff(id, mode),
			},
		},
	});
}
