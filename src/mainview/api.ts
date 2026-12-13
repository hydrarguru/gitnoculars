import { Electroview } from "electrobun/view";
import type {
	AppEnvironment,
	AppRPC,
	BranchEntry,
	CommitGraphPage,
	DiffMode,
	DiffPatch,
	DiffResult,
	FetchAllResult,
	FetchDone,
	FetchProgress,
	MenuAction,
	OpenTarget,
	RepoId,
	RepoRef,
	RepoStatus,
	CommitResult,
	Result,
	StashResult,
	SubmoduleEntry,
	SwitchResult,
	UpdateCheck,
} from "../shared/types";

function subscription<T>() {
	const handlers = new Set<(value: T) => void>();
	return {
		add(handler: (value: T) => void): () => void {
			handlers.add(handler);
			return () => {
				handlers.delete(handler);
			};
		},
		emit(value: T): void {
			for (const handler of handlers) handler(value);
		},
	};
}

const menuActions = subscription<MenuAction>();
const fetchProgress = subscription<FetchProgress>();
const fetchDone = subscription<FetchDone>();

export const onMenuAction = menuActions.add;
export const onFetchProgress = fetchProgress.add;
export const onFetchDone = fetchDone.add;

const rpc = Electroview.defineRPC<AppRPC>({
	maxRequestTime: 10 * 60 * 1000,
	handlers: {
		requests: {},
		messages: {
			menuAction: ({ action }) => menuActions.emit(action),
			fetchProgress: (progress) => fetchProgress.emit(progress),
			fetchDone: (done) => fetchDone.emit(done),
		},
	},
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
	getCommitGraph: (id: RepoId, offset: number, all: boolean): Promise<Result<CommitGraphPage>> =>
		rpc.requestProxy.getCommitGraph({ id, offset, all }),
	getCommitDiff: (id: RepoId, hash: string): Promise<Result<DiffPatch>> =>
		rpc.requestProxy.getCommitDiff({ id, hash }),
	openCommit: (id: RepoId, hash: string): Promise<Result<void>> =>
		rpc.requestProxy.openCommit({ id, hash }),
	openRemote: (id: RepoId): Promise<Result<void>> => rpc.requestProxy.openRemote({ id }),
	switchBranch: (id: RepoId, branch: string): Promise<Result<SwitchResult>> =>
		rpc.requestProxy.switchBranch({ id, branch }),
	getDiff: (id: RepoId, mode: DiffMode): Promise<Result<DiffResult>> =>
		rpc.requestProxy.getDiff({ id, mode }),
	getUntrackedDiff: (id: RepoId, path: string): Promise<Result<DiffResult>> =>
		rpc.requestProxy.getUntrackedDiff({ id, path }),
	getSubmodules: (id: RepoId): Promise<Result<SubmoduleEntry[]>> =>
		rpc.requestProxy.getSubmodules({ id }),
	stageFile: (id: RepoId, path: string): Promise<Result<void>> =>
		rpc.requestProxy.stageFile({ id, path }),
	stageAll: (id: RepoId): Promise<Result<void>> => rpc.requestProxy.stageAll({ id }),
	unstageFile: (id: RepoId, path: string): Promise<Result<void>> =>
		rpc.requestProxy.unstageFile({ id, path }),
	commitStaged: (id: RepoId, message: string): Promise<Result<CommitResult>> =>
		rpc.requestProxy.commitStaged({ id, message }),
	pullRepo: (id: RepoId): Promise<Result<void>> => rpc.requestProxy.pullRepo({ id }),
	pushRepo: (id: RepoId): Promise<Result<void>> => rpc.requestProxy.pushRepo({ id }),
	stashPush: (id: RepoId, message: string): Promise<Result<StashResult>> =>
		rpc.requestProxy.stashPush({ id, message }),
	updateSubmodules: (id: RepoId): Promise<Result<void>> =>
		rpc.requestProxy.updateSubmodules({ id }),
};
