import { Utils, defineElectrobunRPC } from "electrobun/main";
import type { AppEnvironment, AppRPC, Result } from "../shared/types";
import { fail } from "../shared/paths";
import type { GitnocularsService } from "./service";

export interface RpcContext {
	service: GitnocularsService;
	environment: AppEnvironment;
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
				switchBranch: ({ id, branch }) => service.switchBranch(id, branch),
				getDiff: ({ id, mode }) => service.getDiff(id, mode),
			},
		},
	});
}
