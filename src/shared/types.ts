import type { RPCSchema } from "electrobun/main";

export type RepoId = string;

export type ErrorCode =
	| "git_not_found"
	| "invalid_path"
	| "not_a_repo"
	| "duplicate"
	| "unknown_repo"
	| "path_missing"
	| "ownership"
	| "timeout"
	| "fetch_failed"
	| "no_upstream"
	| "dirty_tree"
	| "unknown_branch"
	| "switch_failed"
	| "diff_failed"
	| "status_failed"
	| "invalid_commit"
	| "no_web_remote"
	| "open_failed"
	| "dialog_failed"
	| "update_failed"
	| "store_failed"
	| "missing_identity"
	| "nothing_staged"
	| "nothing_to_stash"
	| "behind_upstream"
	| "stage_failed"
	| "commit_failed"
	| "pull_failed"
	| "push_failed"
	| "stash_failed"
	| "submodule_failed";

export interface AppFailure {
	code: ErrorCode;
	message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: AppFailure };

export interface AppEnvironment {
	gitFound: boolean;
	gitVersion: string | null;
	canUpdate: boolean;
}

export interface RepoRef {
	id: RepoId;
	name: string;
	path: string;
	favourite: boolean;
}

export type OpenTarget = "editor" | "fileManager";

export type MenuAction = "add-repo" | "refresh" | "fetch-all";

export interface UpdateCheck {
	currentVersion: string;
	version: string;
	updateAvailable: boolean;
	updateReady: boolean;
}

export type ChangeKind = "tracked" | "untracked" | "conflicted";

export interface SubmoduleFlags {
	commitChanged: boolean;
	modified: boolean;
	untracked: boolean;
}

export interface ChangedFile {
	path: string;
	origPath?: string;
	kind: ChangeKind;
	indexStatus: string;
	workingStatus: string;
	submodule?: SubmoduleFlags;
}

export interface ChangeSummary {
	staged: number;
	modified: number;
	untracked: number;
	conflicted: number;
	submodules: number;
	total: number;
}

export interface SubmoduleEntry {
	path: string;
	absolutePath: string;
	commit: string;
	initialized: boolean;
	outOfSync: boolean;
	modified: boolean;
	untracked: boolean;
}

export interface CommitResult {
	hash: string;
	shortHash: string;
}

export interface StashResult {
	message: string;
}

export interface RepoStatus {
	head: string | null;
	branch: string | null;
	detached: boolean;
	upstream: string | null;
	ahead: number | null;
	behind: number | null;
	changes: ChangeSummary;
	files: ChangedFile[];
	lastFetch: number | null;
}

export interface BranchEntry {
	name: string;
	kind: "local" | "remote";
	current: boolean;
	upstream: string | null;
	head: string;
}

export interface CommitNode {
	hash: string;
	shortHash: string;
	parents: string[];
	subject: string;
	author: string;
	committedAt: number;
	refs: string[];
}

export interface CommitGraphPage {
	commits: CommitNode[];
	hasMore: boolean;
}

export type DiffMode = "working" | "staged" | "incoming" | "outgoing";

export interface DiffPatch {
	patch: string;
	truncated: boolean;
}

export interface DiffResult extends DiffPatch {
	mode: DiffMode;
}

export interface FetchOutcome {
	id: RepoId;
	ok: boolean;
	error?: AppFailure;
}

export interface FetchAllResult {
	results: FetchOutcome[];
	error?: AppFailure;
}

export interface FetchProgress {
	id: RepoId;
	phase: string;
	percent: number | null;
}

export interface FetchDone {
	id: RepoId;
	ok: boolean;
}

export interface SwitchResult {
	branch: string;
}

export interface AppRPC {
	bun: RPCSchema<{
		requests: {
			getEnvironment: { params: {}; response: Result<AppEnvironment> };
			pickRepoFolder: { params: {}; response: Result<string[]> };
			addRepo: { params: { path: string }; response: Result<RepoRef> };
			removeRepo: { params: { id: RepoId }; response: Result<void> };
			setFavourite: {
				params: { id: RepoId; favourite: boolean };
				response: Result<RepoRef>;
			};
			openRepo: {
				params: { id: RepoId; target: OpenTarget };
				response: Result<void>;
			};
			checkForUpdate: { params: {}; response: Result<UpdateCheck> };
			applyUpdate: { params: {}; response: Result<void> };
			listRepos: { params: {}; response: Result<RepoRef[]> };
			getStatus: { params: { id: RepoId }; response: Result<RepoStatus> };
			fetchRepo: { params: { id: RepoId }; response: Result<void> };
			fetchAll: { params: {}; response: FetchAllResult };
			listBranches: { params: { id: RepoId }; response: Result<BranchEntry[]> };
			getCommitGraph: {
				params: { id: RepoId; offset: number; all: boolean };
				response: Result<CommitGraphPage>;
			};
			getCommitDiff: {
				params: { id: RepoId; hash: string };
				response: Result<DiffPatch>;
			};
			getSubmodules: {
				params: { id: RepoId };
				response: Result<SubmoduleEntry[]>;
			};
			stageFile: {
				params: { id: RepoId; path: string };
				response: Result<void>;
			};
			stageAll: { params: { id: RepoId }; response: Result<void> };
			unstageFile: {
				params: { id: RepoId; path: string };
				response: Result<void>;
			};
			commitStaged: {
				params: { id: RepoId; message: string };
				response: Result<CommitResult>;
			};
			pullRepo: { params: { id: RepoId }; response: Result<void> };
			pushRepo: { params: { id: RepoId }; response: Result<void> };
			stashPush: {
				params: { id: RepoId; message: string };
				response: Result<StashResult>;
			};
			updateSubmodules: { params: { id: RepoId }; response: Result<void> };
			openCommit: {
				params: { id: RepoId; hash: string };
				response: Result<void>;
			};
			openRemote: {
				params: { id: RepoId };
				response: Result<void>;
			};
			switchBranch: {
				params: { id: RepoId; branch: string };
				response: Result<SwitchResult>;
			};
			getDiff: {
				params: { id: RepoId; mode: DiffMode };
				response: Result<DiffResult>;
			};
			getUntrackedDiff: {
				params: { id: RepoId; path: string };
				response: Result<DiffResult>;
			};
		};
		messages: {};
	}>;
	webview: RPCSchema<{
		requests: {};
		messages: {
			menuAction: { action: MenuAction };
			fetchProgress: FetchProgress;
			fetchDone: FetchDone;
		};
	}>;
}
