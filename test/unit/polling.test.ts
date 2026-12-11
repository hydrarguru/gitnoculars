import { describe, expect, test } from "bun:test";
import type { PollState } from "../../src/mainview/polling";
import {
	AUTO_FETCH_INTERVAL_MS,
	POLL_INTERVAL_MS,
	shouldAutoFetch,
	shouldPoll,
	shouldRunOnFocus,
} from "../../src/mainview/polling";

const NOW = 1_700_000_000_000;

function makeState(overrides: Partial<PollState> = {}): PollState {
	return {
		focused: true,
		hidden: false,
		inFlight: false,
		lastRunMs: NOW - POLL_INTERVAL_MS,
		...overrides,
	};
}

describe("intervals", () => {
	test("status polls every minute and auto-fetch every fifteen minutes", () => {
		expect(POLL_INTERVAL_MS).toBe(60_000);
		expect(AUTO_FETCH_INTERVAL_MS).toBe(15 * 60_000);
	});
});

describe("shouldPoll", () => {
	test("runs when focused, visible, idle, and due", () => {
		expect(shouldPoll(makeState(), NOW)).toBe(true);
	});

	test("waits until a full interval has passed", () => {
		expect(shouldPoll(makeState({ lastRunMs: NOW - POLL_INTERVAL_MS + 1 }), NOW)).toBe(false);
		expect(shouldPoll(makeState({ lastRunMs: NOW - POLL_INTERVAL_MS }), NOW)).toBe(true);
	});

	test("skips while the window is hidden", () => {
		expect(shouldPoll(makeState({ hidden: true }), NOW)).toBe(false);
	});

	test("skips while the window is unfocused", () => {
		expect(shouldPoll(makeState({ focused: false }), NOW)).toBe(false);
	});

	test("skips while a previous poll is still running", () => {
		expect(shouldPoll(makeState({ inFlight: true }), NOW)).toBe(false);
	});

	test("stays quiet when the last poll is in the future", () => {
		expect(shouldPoll(makeState({ lastRunMs: NOW + 1 }), NOW)).toBe(false);
	});
});

describe("shouldRunOnFocus", () => {
	test("runs immediately even when a poll just finished", () => {
		expect(shouldRunOnFocus(makeState({ lastRunMs: NOW }))).toBe(true);
	});

	test("skips a hidden window", () => {
		expect(shouldRunOnFocus(makeState({ hidden: true }))).toBe(false);
	});

	test("skips an unfocused window", () => {
		expect(shouldRunOnFocus(makeState({ focused: false }))).toBe(false);
	});

	test("skips while a previous poll is still running", () => {
		expect(shouldRunOnFocus(makeState({ inFlight: true }))).toBe(false);
	});
});

describe("shouldAutoFetch", () => {
	test("does not fetch on the one-minute status cadence", () => {
		expect(shouldAutoFetch(makeState({ lastRunMs: NOW - POLL_INTERVAL_MS }), NOW)).toBe(false);
	});

	test("fetches once fifteen minutes have passed", () => {
		expect(shouldAutoFetch(makeState({ lastRunMs: NOW - AUTO_FETCH_INTERVAL_MS }), NOW)).toBe(true);
		expect(shouldAutoFetch(makeState({ lastRunMs: NOW - AUTO_FETCH_INTERVAL_MS + 1 }), NOW)).toBe(
			false,
		);
	});

	test("skips while hidden, unfocused, or already running", () => {
		const due = NOW - AUTO_FETCH_INTERVAL_MS;
		expect(shouldAutoFetch(makeState({ hidden: true, lastRunMs: due }), NOW)).toBe(false);
		expect(shouldAutoFetch(makeState({ focused: false, lastRunMs: due }), NOW)).toBe(false);
		expect(shouldAutoFetch(makeState({ inFlight: true, lastRunMs: due }), NOW)).toBe(false);
	});
});
