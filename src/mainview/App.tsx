import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { AppEnvironment, MenuAction, RepoRef } from "../shared/types";
import { api, onMenuAction } from "./api";
import { Icon } from "./Icon";
import { Overview } from "./Overview";
import { writeLastRepoId } from "./preferences";
import { RepoDetail } from "./RepoDetail";
import { SettingsProvider } from "./settings";
import { Spinner } from "./StatusBadge";
import { PRIMARY_BUTTON, QUIET_BUTTON, SMALL_BUTTON } from "./ui";

function CenteredPanel({ children }: { children: ReactNode }) {
	return (
		<div className="app-screen flex items-center justify-center px-6 py-10">
			<div className="w-full max-w-lg rounded-card border border-rule bg-paper p-6 shadow-(--shadow-card)">
				{children}
			</div>
		</div>
	);
}

function App() {
	const [environment, setEnvironment] = useState<AppEnvironment | null>(null);
	const [environmentError, setEnvironmentError] = useState<string | null>(null);
	const [checking, setChecking] = useState(true);
	const [selectedRepo, setSelectedRepo] = useState<RepoRef | null>(null);
	const [pendingMenuAction, setPendingMenuAction] = useState<MenuAction | null>(null);
	const [updateVersion, setUpdateVersion] = useState<string | null>(null);
	const [updateDismissed, setUpdateDismissed] = useState(false);
	const [applyingUpdate, setApplyingUpdate] = useState(false);
	const [updateError, setUpdateError] = useState<string | null>(null);

	const checkEnvironment = useCallback(async () => {
		setChecking(true);
		const result = await api.getEnvironment();
		setChecking(false);
		if (result.ok) {
			setEnvironment(result.value);
			setEnvironmentError(null);
		} else {
			setEnvironmentError(result.error.message);
		}
	}, []);

	const backToOverview = useCallback(() => {
		writeLastRepoId(null);
		setSelectedRepo(null);
	}, []);

	const openRepo = useCallback((repo: RepoRef) => {
		writeLastRepoId(repo.id);
		setSelectedRepo(repo);
	}, []);

	const handleMenuActionHandled = useCallback(() => setPendingMenuAction(null), []);

	useEffect(
		() =>
			onMenuAction((action) => {
				backToOverview();
				setPendingMenuAction(action);
			}),
		[backToOverview],
	);

	useEffect(() => {
		void checkEnvironment();
	}, [checkEnvironment]);

	useEffect(() => {
		if (environment === null || !environment.canUpdate) return;

		let cancelled = false;
		void api.checkForUpdate().then((result) => {
			if (cancelled || !result.ok || !result.value.updateReady) return;
			setUpdateVersion(result.value.version);
		});
		return () => {
			cancelled = true;
		};
	}, [environment]);

	async function handleApplyUpdate() {
		setApplyingUpdate(true);
		setUpdateError(null);
		const result = await api.applyUpdate();
		setApplyingUpdate(false);
		if (!result.ok) setUpdateError(result.error.message);
	}

	let content: ReactNode;

	if (environmentError !== null) {
		content = (
			<CenteredPanel>
				<h1>Gitnoculars could not start</h1>
				<p role="alert" className="mt-2 text-sm break-words text-error">
					{environmentError}
				</p>
				<button
					type="button"
					className={`${PRIMARY_BUTTON} mt-4`}
					onClick={() => void checkEnvironment()}
					disabled={checking}
				>
					Try again
				</button>
			</CenteredPanel>
		);
	} else if (environment === null) {
		content = (
			<div className="app-screen flex items-center justify-center gap-2 px-6 text-sm text-muted">
				<Spinner label="Starting Gitnoculars" />
				Checking Git…
			</div>
		);
	} else if (!environment.gitFound) {
		content = (
			<CenteredPanel>
				<h1>Git not found</h1>
				<p className="mt-3 text-sm text-ink-2">
					Gitnoculars needs Git installed and available on your PATH before it can read
					repositories.
				</p>
				<ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
					<li>
						Download and install Git from{" "}
						<code className="font-outlier text-[13px] text-ink">git-scm.com/downloads</code>.
					</li>
					<li>
						Make sure the <code className="font-outlier text-[13px] text-ink">git</code> command
						works in a new terminal and that its folder is on your PATH.
					</li>
					<li>Restart Gitnoculars.</li>
				</ol>
				<button
					type="button"
					className={`${PRIMARY_BUTTON} mt-5`}
					onClick={() => void checkEnvironment()}
					disabled={checking}
				>
					{checking && <Spinner label="Checking for Git" />}
					Check again
				</button>
			</CenteredPanel>
		);
	} else if (selectedRepo !== null) {
		content = <RepoDetail repo={selectedRepo} onBack={backToOverview} onOpenRepo={openRepo} />;
	} else {
		content = (
			<Overview
				onOpenRepo={openRepo}
				menuAction={pendingMenuAction}
				onMenuActionHandled={handleMenuActionHandled}
			/>
		);
	}

	const showUpdate = updateVersion !== null && !updateDismissed;

	return (
		<SettingsProvider>
			<div className="app-screen bg-paper text-ink">
				<div className="titlebar-drag" aria-hidden="true" />
				{showUpdate && (
					<div role="status" className="border-b border-rule bg-accent-wash">
						<div className="mx-auto flex max-w-(--container) flex-wrap items-center gap-x-3 gap-y-2 px-6 py-2 text-sm">
							<Icon name="download" className="size-4 text-accent" />
							<p className="min-w-0 flex-1">
								Gitnoculars {updateVersion} is ready. Restart to finish updating.
							</p>
							{updateError !== null && (
								<p role="alert" className="text-error">
									{updateError}
								</p>
							)}
							<button
								type="button"
								className={SMALL_BUTTON}
								disabled={applyingUpdate}
								onClick={() => void handleApplyUpdate()}
							>
								{applyingUpdate && <Spinner label="Restarting to update" />}
								{applyingUpdate ? "Restarting…" : "Restart to update"}
							</button>
							<button
								type="button"
								className={QUIET_BUTTON}
								disabled={applyingUpdate}
								onClick={() => setUpdateDismissed(true)}
							>
								Later
							</button>
						</div>
					</div>
				)}
				{content}
			</div>
		</SettingsProvider>
	);
}

export default App;
