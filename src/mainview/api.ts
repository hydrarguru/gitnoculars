import { Electroview, createRPC } from "electrobun/view";
import type {
	AppEnvironment,
	AppRPC,
	BranchEntry,
	CommitLog,
	DiffMode,
	DiffResult,
	FetchAllResult,
	OpenTarget,
	RepoId,
	RepoRef,
	RepoStatus,
	Result,
	SwitchResult,
	UpdateCheck,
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
	setFavourite: (id: RepoId, favourite: boolean): Promise<Result<RepoRef>> =>
		rpc.requestProxy.setFavourite({ id, favourite }),
	openRepo: (id: RepoId, target: OpenTarget): Promise<Result<void>> =>
		rpc.requestProxy.openRepo({ id, target }),
	checkForUpdate: (): Promise<Result<UpdateCheck>> => rpc.requestProxy.checkForUpdate({}),
	applyUpdate: (): Promise<Result<void>> => rpc.requestProxy.applyUpdate({}),
	listRepos: (): Promise<Result<RepoRef[]>> => rpc.requestProxy.listRepos({}),
	getStatus: (id: RepoId): Promise<Result<RepoStatus>> => rpc.requestProxy.getStatus({ id }),
	fetchRepo: (id: RepoId): Promise<Result<void>> => rpc.requestProxy.fetchRepo({ id }),
	fetchAll: (): Promise<FetchAllResult> => rpc.requestProxy.fetchAll({}),
	listBranches: (id: RepoId): Promise<Result<BranchEntry[]>> =>
		rpc.requestProxy.listBranches({ id }),
	listCommits: (id: RepoId, offset: number): Promise<Result<CommitLog>> =>
		rpc.requestProxy.listCommits({ id, offset }),
	openCommit: (id: RepoId, hash: string): Promise<Result<void>> =>
		rpc.requestProxy.openCommit({ id, hash }),
	openRemote: (id: RepoId): Promise<Result<void>> => rpc.requestProxy.openRemote({ id }),
	switchBranch: (id: RepoId, branch: string): Promise<Result<SwitchResult>> =>
		rpc.requestProxy.switchBranch({ id, branch }),
	getDiff: (id: RepoId, mode: DiffMode): Promise<Result<DiffResult>> =>
		rpc.requestProxy.getDiff({ id, mode }),
};
