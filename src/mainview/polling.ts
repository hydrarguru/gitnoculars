export const POLL_INTERVAL_MS = 60_000;
export const AUTO_FETCH_INTERVAL_MS = 15 * 60_000;

export interface PollState {
	focused: boolean;
	hidden: boolean;
	inFlight: boolean;
	lastRunMs: number;
}

function isDue(state: PollState, nowMs: number, intervalMs: number): boolean {
	if (state.hidden || !state.focused || state.inFlight) return false;
	return nowMs - state.lastRunMs >= intervalMs;
}

export function shouldPoll(state: PollState, nowMs: number): boolean {
	return isDue(state, nowMs, POLL_INTERVAL_MS);
}

export function shouldAutoFetch(state: PollState, nowMs: number): boolean {
	return isDue(state, nowMs, AUTO_FETCH_INTERVAL_MS);
}

export function shouldRunOnFocus(state: PollState): boolean {
	return !state.hidden && state.focused && !state.inFlight;
}
