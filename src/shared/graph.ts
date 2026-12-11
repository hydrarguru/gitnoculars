export interface GraphCommit {
	hash: string;
	parents: readonly string[];
}

export type GraphEdge =
	| { kind: "into"; from: number }
	| { kind: "through"; lane: number; dangling?: true }
	| { kind: "out"; to: number }
	| { kind: "dangling"; to: number };

export interface GraphRow {
	row: number;
	lane: number;
	lanes: number;
	edges: GraphEdge[];
}

interface Lane {
	hash: string;
	dangling: boolean;
}

function growLanes(lanes: (Lane | null)[], lane: number): void {
	while (lanes.length <= lane) lanes.push(null);
}

function freeLane(lanes: (Lane | null)[]): number {
	const free = lanes.indexOf(null);
	return free === -1 ? lanes.length : free;
}

function edgeLane(edge: GraphEdge): number {
	switch (edge.kind) {
		case "into":
			return edge.from;
		case "through":
			return edge.lane;
		default:
			return edge.to;
	}
}

export function layoutGraph(commits: readonly GraphCommit[]): GraphRow[] {
	const known = new Set(commits.map((commit) => commit.hash));
	const lanes: (Lane | null)[] = [];
	const rows: GraphRow[] = [];

	commits.forEach((commit, row) => {
		const waiting: number[] = [];
		for (let index = 0; index < lanes.length; index += 1) {
			if (lanes[index]?.hash === commit.hash) waiting.push(index);
		}

		let lane = waiting[0];
		if (lane === undefined) {
			lane = freeLane(lanes);
			growLanes(lanes, lane);
		}

		const activeAbove = lanes.map((state) => (state === null ? null : state.dangling));
		const waitingSet = new Set(waiting);

		const into: GraphEdge[] = waiting.map((from) => ({ kind: "into", from }));
		for (const index of waiting) lanes[index] = null;

		const outgoing: GraphEdge[] = [];
		const seen = new Set<string>();
		for (const parent of commit.parents) {
			if (seen.has(parent)) continue;
			seen.add(parent);

			const existing = lanes.findIndex((state) => state?.hash === parent);
			if (existing !== -1) {
				outgoing.push({ kind: "out", to: existing });
				continue;
			}

			const target = lanes[lane] === null ? lane : freeLane(lanes);
			growLanes(lanes, target);
			const dangling = !known.has(parent);
			lanes[target] = { hash: parent, dangling };
			outgoing.push(dangling ? { kind: "dangling", to: target } : { kind: "out", to: target });
		}

		const through: GraphEdge[] = [];
		activeAbove.forEach((dangling, index) => {
			if (dangling === null || waitingSet.has(index)) return;
			through.push(
				dangling
					? { kind: "through", lane: index, dangling: true }
					: { kind: "through", lane: index },
			);
		});

		const maxLane = Math.max(
			lane,
			...into.map(edgeLane),
			...through.map(edgeLane),
			...outgoing.map(edgeLane),
		);
		rows.push({ row, lane, lanes: maxLane + 1, edges: [...into, ...through, ...outgoing] });
	});

	return rows;
}
