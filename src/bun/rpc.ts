import { Utils, defineElectrobunRPC } from "electrobun/main";
import type { AppEnvironment, AppRPC, Result } from "../shared/types";
import { fail } from "../shared/paths";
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
				listRepos: () => service.listRepos(),
				getStatus: ({ id }) => service.getStatus(id),
				fetchRepo: ({ id }) => service.fetchRepo(id),
				fetchAll: () => service.fetchAll(),
				listBranches: ({ id }) => service.listBranches(id),
				listCommits: ({ id, offset }) => service.listCommits(id, offset),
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
