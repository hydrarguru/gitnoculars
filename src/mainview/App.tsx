import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { AppEnvironment, RepoRef } from "../shared/types";
import { api } from "./api";
import { Overview } from "./Overview";
import { RepoDetail } from "./RepoDetail";
import { Spinner } from "./StatusBadge";
import { PRIMARY_BUTTON } from "./ui";

function CenteredPanel({ children }: { children: ReactNode }) {
	return (
		<div className="flex min-h-screen items-center justify-center px-6 py-10">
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

	useEffect(() => {
		void checkEnvironment();
	}, [checkEnvironment]);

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
			<div className="flex min-h-screen items-center justify-center gap-2 px-6 text-sm text-muted">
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
		content = <RepoDetail repo={selectedRepo} onBack={() => setSelectedRepo(null)} />;
	} else {
		content = <Overview onOpenRepo={setSelectedRepo} />;
	}

	return <div className="min-h-screen bg-paper text-ink">{content}</div>;
}

export default App;
