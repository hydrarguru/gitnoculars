import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { AppEnvironment, RepoRef } from "../shared/types";
import { api } from "./api";
import { Overview } from "./Overview";
import { RepoDetail } from "./RepoDetail";
import { Spinner } from "./StatusBadge";

const PRIMARY_BUTTON =
	"inline-flex items-center justify-center gap-1.5 rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-neutral-950";

function CenteredPanel({ children }: { children: ReactNode }) {
	return (
		<div className="flex min-h-screen items-center justify-center px-6 py-10">
			<div className="w-full max-w-lg rounded-xl border border-neutral-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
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
				<h1 className="text-lg font-semibold">Gitnoculars could not start</h1>
				<p role="alert" className="mt-2 text-sm break-words text-red-700 dark:text-red-400">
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
			<div className="flex min-h-screen items-center justify-center gap-2 px-6 text-sm text-neutral-500 dark:text-neutral-400">
				<Spinner label="Starting Gitnoculars" />
				Checking Git…
			</div>
		);
	} else if (!environment.gitFound) {
		content = (
			<CenteredPanel>
				<p className="text-xs font-medium tracking-wide text-red-700 uppercase dark:text-red-400">
					Setup required
				</p>
				<h1 className="mt-1 text-xl font-semibold">Git not found</h1>
				<p className="mt-3 text-sm text-neutral-600 dark:text-neutral-300">
					Gitnoculars needs Git installed and available on your PATH before it can read
					repositories.
				</p>
				<ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm text-neutral-600 dark:text-neutral-300">
					<li>
						Download and install Git from{" "}
						<code className="font-mono text-[13px]">git-scm.com/downloads</code>.
					</li>
					<li>
						Make sure the <code className="font-mono text-[13px]">git</code> command works in a new
						terminal and that its folder is on your PATH.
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

	return (
		<div className="min-h-screen bg-neutral-50 font-sans text-neutral-900 antialiased dark:bg-neutral-950 dark:text-neutral-100">
			{content}
		</div>
	);
}

export default App;
