import { useMemo } from "react";
import { layoutGraph } from "../shared/graph";
import type { GraphEdge, GraphRow } from "../shared/graph";
import type { CommitNode } from "../shared/types";
import { relativeTime } from "./format";

const LANE_STEP = 12;
const ROW_HEIGHT = 40;
const LANE_MID = ROW_HEIGHT / 2;
const DOT_RADIUS = 4;
const MAX_REFS = 2;

const LANE_CLASSES = ["text-accent", "text-warning", "text-success", "text-error", "text-muted"];

const BRANCH_CHIP = "border-accent/40 bg-accent-wash text-accent";
const TAG_CHIP = "border-warning/40 bg-warning-wash text-warning";
const REMOTE_CHIP = "border-rule-2 bg-paper-2 text-ink-2";

function laneX(lane: number): number {
	return lane * LANE_STEP + LANE_STEP / 2;
}

function laneClass(lane: number): string {
	return LANE_CLASSES[lane % LANE_CLASSES.length];
}

function edgePath(
	edge: GraphEdge,
	dotLane: number,
): { d: string; lane: number; dangling: boolean } {
	switch (edge.kind) {
		case "through": {
			const x = laneX(edge.lane);
			return {
				d: `M ${x} 0 V ${ROW_HEIGHT}`,
				lane: edge.lane,
				dangling: edge.dangling === true,
			};
		}
		case "into": {
			const from = laneX(edge.from);
			const to = laneX(dotLane);
			return {
				d: `M ${from} 0 Q ${from} ${LANE_MID} ${to} ${LANE_MID}`,
				lane: edge.from,
				dangling: false,
			};
		}
		default: {
			const from = laneX(dotLane);
			const to = laneX(edge.to);
			return {
				d: `M ${from} ${LANE_MID} Q ${to} ${LANE_MID} ${to} ${ROW_HEIGHT}`,
				lane: edge.to,
				dangling: edge.kind === "dangling",
			};
		}
	}
}

function RowGraph({ row }: { row: GraphRow }) {
	const width = row.lanes * LANE_STEP;
	return (
		<svg
			aria-hidden="true"
			width={width}
			height={ROW_HEIGHT}
			viewBox={`0 0 ${width} ${ROW_HEIGHT}`}
			className="shrink-0"
		>
			{row.edges.map((edge, index) => {
				const path = edgePath(edge, row.lane);
				return (
					<path
						key={index}
						d={path.d}
						fill="none"
						stroke="currentColor"
						strokeWidth={1.5}
						strokeLinecap="round"
						strokeDasharray={path.dangling ? "3 2" : undefined}
						className={laneClass(path.lane)}
					/>
				);
			})}
			<circle
				cx={laneX(row.lane)}
				cy={LANE_MID}
				r={DOT_RADIUS}
				fill="var(--color-paper)"
				stroke="currentColor"
				strokeWidth={2}
				className={laneClass(row.lane)}
			/>
		</svg>
	);
}

function refChipClass(ref: string): string {
	if (ref.startsWith("tag: ")) return TAG_CHIP;
	if (ref.startsWith("HEAD")) return BRANCH_CHIP;
	if (ref.includes("/")) return REMOTE_CHIP;
	return BRANCH_CHIP;
}

function refChipLabel(ref: string): string {
	return ref.startsWith("HEAD -> ") ? ref.slice("HEAD -> ".length) : ref;
}

function RefChips({ refs }: { refs: string[] }) {
	if (refs.length === 0) return null;

	const visible = refs.slice(0, MAX_REFS);
	const overflow = refs.length - visible.length;
	return (
		<span className="flex shrink-0 items-center gap-1">
			{visible.map((ref) => (
				<span
					key={ref}
					title={ref}
					className={`inline-block max-w-28 truncate rounded-full border px-1.5 text-[10px] leading-4 font-medium ${refChipClass(ref)}`}
				>
					{refChipLabel(ref)}
				</span>
			))}
			{overflow > 0 && <span className="font-outlier text-[10px] text-muted">+{overflow}</span>}
		</span>
	);
}

export function CommitGraph({
	commits,
	selectedHash,
	onSelect,
}: {
	commits: CommitNode[];
	selectedHash: string | null;
	onSelect: (commit: CommitNode) => void;
}) {
	// ponytail: lanes recomputed over every loaded commit on each page; O(n²) across pages, revisit if histories get huge.
	const rows = useMemo(() => layoutGraph(commits), [commits]);

	return (
		<ul>
			{commits.map((commit, index) => {
				const selected = commit.hash === selectedHash;
				const time = relativeTime(commit.committedAt);
				return (
					<li key={commit.hash} className="border-b border-rule">
						<button
							type="button"
							aria-pressed={selected}
							aria-label={`${commit.shortHash} ${commit.subject}, by ${commit.author}, ${time}`}
							title={commit.subject}
							onClick={() => onSelect(commit)}
							className={`flex h-10 w-full min-w-0 items-center gap-2 pr-2 text-left transition-colors duration-(--dur-micro) hover:bg-paper-2 ${
								selected ? "bg-accent-wash" : ""
							}`}
						>
							<RowGraph row={rows[index]} />
							<span className="w-14 shrink-0 font-outlier text-xs text-muted">
								{commit.shortHash}
							</span>
							<span className="min-w-0 flex-1">
								<span className="block truncate text-sm text-ink-2">{commit.subject}</span>
								<span className="flex min-w-0 items-center gap-1.5 overflow-hidden text-xs leading-4 text-muted">
									<span className="truncate" title={new Date(commit.committedAt).toLocaleString()}>
										{commit.author} · {time}
									</span>
									<RefChips refs={commit.refs} />
								</span>
							</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}
