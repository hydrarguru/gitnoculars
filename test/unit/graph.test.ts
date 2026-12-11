import { describe, expect, test } from "bun:test";
import { layoutGraph } from "../../src/shared/graph";

function commit(hash: string, parents: string[] = []) {
	return { hash, parents };
}

describe("layoutGraph", () => {
	test("keeps a linear history in lane 0", () => {
		const rows = layoutGraph([commit("a", ["b"]), commit("b", ["c"]), commit("c")]);

		expect(rows).toEqual([
			{ row: 0, lane: 0, lanes: 1, edges: [{ kind: "out", to: 0 }] },
			{
				row: 1,
				lane: 0,
				lanes: 1,
				edges: [
					{ kind: "into", from: 0 },
					{ kind: "out", to: 0 },
				],
			},
			{ row: 2, lane: 0, lanes: 1, edges: [{ kind: "into", from: 0 }] },
		]);
	});

	test("opens a second lane for the extra parent of a merge", () => {
		const rows = layoutGraph([
			commit("m", ["a", "b"]),
			commit("a", ["base"]),
			commit("b", ["base"]),
			commit("base"),
		]);

		expect(rows).toEqual([
			{
				row: 0,
				lane: 0,
				lanes: 2,
				edges: [
					{ kind: "out", to: 0 },
					{ kind: "out", to: 1 },
				],
			},
			{
				row: 1,
				lane: 0,
				lanes: 2,
				edges: [
					{ kind: "into", from: 0 },
					{ kind: "through", lane: 1 },
					{ kind: "out", to: 0 },
				],
			},
			{
				row: 2,
				lane: 1,
				lanes: 2,
				edges: [
					{ kind: "into", from: 1 },
					{ kind: "through", lane: 0 },
					{ kind: "out", to: 0 },
				],
			},
			{ row: 3, lane: 0, lanes: 1, edges: [{ kind: "into", from: 0 }] },
		]);
	});

	test("opens a lane per parent for an octopus merge", () => {
		const rows = layoutGraph([
			commit("m", ["a", "b", "c"]),
			commit("a", ["base"]),
			commit("b", ["base"]),
			commit("c", ["base"]),
			commit("base"),
		]);

		expect(rows).toEqual([
			{
				row: 0,
				lane: 0,
				lanes: 3,
				edges: [
					{ kind: "out", to: 0 },
					{ kind: "out", to: 1 },
					{ kind: "out", to: 2 },
				],
			},
			{
				row: 1,
				lane: 0,
				lanes: 3,
				edges: [
					{ kind: "into", from: 0 },
					{ kind: "through", lane: 1 },
					{ kind: "through", lane: 2 },
					{ kind: "out", to: 0 },
				],
			},
			{
				row: 2,
				lane: 1,
				lanes: 3,
				edges: [
					{ kind: "into", from: 1 },
					{ kind: "through", lane: 0 },
					{ kind: "through", lane: 2 },
					{ kind: "out", to: 0 },
				],
			},
			{
				row: 3,
				lane: 2,
				lanes: 3,
				edges: [
					{ kind: "into", from: 2 },
					{ kind: "through", lane: 0 },
					{ kind: "out", to: 0 },
				],
			},
			{ row: 4, lane: 0, lanes: 1, edges: [{ kind: "into", from: 0 }] },
		]);
	});

	test("draws root commits with no incoming or outgoing edges", () => {
		const rows = layoutGraph([commit("a"), commit("b")]);

		expect(rows).toEqual([
			{ row: 0, lane: 0, lanes: 1, edges: [] },
			{ row: 1, lane: 0, lanes: 1, edges: [] },
		]);
	});

	test("keeps a dangling lane when a parent is outside the page", () => {
		const rows = layoutGraph([commit("a", ["missing"]), commit("b")]);

		expect(rows).toEqual([
			{ row: 0, lane: 0, lanes: 1, edges: [{ kind: "dangling", to: 0 }] },
			{
				row: 1,
				lane: 1,
				lanes: 2,
				edges: [{ kind: "through", lane: 0, dangling: true }],
			},
		]);
	});

	test("places two tips in separate lanes and joins them at their parent", () => {
		const rows = layoutGraph([commit("a", ["root"]), commit("b", ["root"]), commit("root")]);

		expect(rows).toEqual([
			{ row: 0, lane: 0, lanes: 1, edges: [{ kind: "out", to: 0 }] },
			{
				row: 1,
				lane: 1,
				lanes: 2,
				edges: [
					{ kind: "through", lane: 0 },
					{ kind: "out", to: 0 },
				],
			},
			{ row: 2, lane: 0, lanes: 1, edges: [{ kind: "into", from: 0 }] },
		]);
	});

	test("reuses the lane freed by an interleaved branch that ends", () => {
		const rows = layoutGraph([
			commit("a", ["b"]),
			commit("c", ["d"]),
			commit("b", ["e"]),
			commit("d"),
			commit("x", ["e"]),
			commit("e"),
		]);

		expect(rows).toEqual([
			{ row: 0, lane: 0, lanes: 1, edges: [{ kind: "out", to: 0 }] },
			{
				row: 1,
				lane: 1,
				lanes: 2,
				edges: [
					{ kind: "through", lane: 0 },
					{ kind: "out", to: 1 },
				],
			},
			{
				row: 2,
				lane: 0,
				lanes: 2,
				edges: [
					{ kind: "into", from: 0 },
					{ kind: "through", lane: 1 },
					{ kind: "out", to: 0 },
				],
			},
			{
				row: 3,
				lane: 1,
				lanes: 2,
				edges: [
					{ kind: "into", from: 1 },
					{ kind: "through", lane: 0 },
				],
			},
			{
				row: 4,
				lane: 1,
				lanes: 2,
				edges: [
					{ kind: "through", lane: 0 },
					{ kind: "out", to: 0 },
				],
			},
			{ row: 5, lane: 0, lanes: 1, edges: [{ kind: "into", from: 0 }] },
		]);
	});

	test("is deterministic and leaves the input untouched", () => {
		const input = [commit("a", ["b"]), commit("b", ["c"]), commit("c")];
		const snapshot = structuredClone(input);

		const first = layoutGraph(input);

		expect(input).toEqual(snapshot);
		expect(layoutGraph(input)).toEqual(first);
	});
});
