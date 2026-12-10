import { useMemo } from "react";
import { ColorSchemeType } from "diff2html/lib/types";
import { html as renderDiffHtml } from "diff2html";
import "diff2html/bundles/css/diff2html.min.css";
import type { DiffResult } from "../shared/types";
import { Spinner } from "./StatusBadge";

export interface DiffState {
	loading: boolean;
	result?: DiffResult;
	error?: string;
}

const DIFF_OPTIONS = {
	drawFileList: false,
	outputFormat: "line-by-line" as const,
	matching: "lines" as const,
	colorScheme: ColorSchemeType.AUTO,
};

export function DiffView({ state, untracked = 0 }: { state?: DiffState; untracked?: number }) {
	const html = useMemo(() => {
		if (state?.result === undefined || state.result.patch.trim().length === 0) return "";
		return renderDiffHtml(state.result.patch, DIFF_OPTIONS);
	}, [state?.result]);

	if (state === undefined || state.loading) {
		return (
			<div className="flex items-center gap-2 py-6 text-sm text-muted">
				<Spinner label="Loading diff" />
				Loading diff…
			</div>
		);
	}

	if (state.error !== undefined) {
		return (
			<p role="alert" className="py-4 text-sm break-words text-error">
				{state.error}
			</p>
		);
	}

	if (html === "") {
		return (
			<div>
				{state.result?.truncated === true && <TruncatedNotice />}
				<p className="py-6 text-sm text-muted">
					{untracked > 0
						? `No diff to show. ${untracked} untracked ${untracked === 1 ? "file is" : "files are"} not included in diffs.`
						: "No changes"}
				</p>
			</div>
		);
	}

	return (
		<div>
			{state.result?.truncated === true && <TruncatedNotice />}
			<div className="diff-view" dangerouslySetInnerHTML={{ __html: html }} />
		</div>
	);
}

function TruncatedNotice() {
	return (
		<p className="mb-3 rounded-input border border-warning/40 bg-warning-wash px-2 py-1 text-xs font-medium text-warning">
			Diff truncated at 2 MB
		</p>
	);
}
