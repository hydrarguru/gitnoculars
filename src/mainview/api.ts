import { Electroview, createRPC } from "electrobun/view";
import type {
	AppEnvironment,
	AppRPC,
	BranchEntry,
	DiffMode,
	DiffResult,
	FetchAllResult,
	RepoId,
	RepoRef,
	RepoStatus,
	Result,
	SwitchResult,
} from "../shared/types";

const rpc = createRPC<AppRPC["webview"], AppRPC["bun"]>({
	maxRequestTime: 10 * 60 * 1000,
});

new Electroview({ rpc });

export const api = {
	getEnvironment: (): Promise<Result<AppEnvironment>> => rpc.requestProxy.getEnvironment({}),
	pickRepoFolder: (): Promise<Result<string[]>> => rpc.requestProxy.pickRepoFolder({}),
	addRepo: (path: string): Promise<Result<RepoRef>> => rpc.requestProxy.addRepo({ path }),
	removeRepo: (id: RepoId): Promise<Result<void>> => rpc.requestProxy.removeRepo({ id }),
	listRepos: (): Promise<Result<RepoRef[]>> => rpc.requestProxy.listRepos({}),
	getStatus: (id: RepoId): Promise<Result<RepoStatus>> => rpc.requestProxy.getStatus({ id }),
	fetchRepo: (id: RepoId): Promise<Result<void>> => rpc.requestProxy.fetchRepo({ id }),
	fetchAll: (): Promise<FetchAllResult> => rpc.requestProxy.fetchAll({}),
	listBranches: (id: RepoId): Promise<Result<BranchEntry[]>> =>
		rpc.requestProxy.listBranches({ id }),
	switchBranch: (id: RepoId, branch: string): Promise<Result<SwitchResult>> =>
		rpc.requestProxy.switchBranch({ id, branch }),
	getDiff: (id: RepoId, mode: DiffMode): Promise<Result<DiffResult>> =>
		rpc.requestProxy.getDiff({ id, mode }),
};
