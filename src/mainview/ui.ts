import type { RepoStatus } from "../shared/types";

const CONTROL =
	"inline-flex h-9 items-center justify-center gap-2 rounded-input border px-3.5 font-display text-sm font-medium whitespace-nowrap transition-[background-color,color,transform] duration-(--dur-micro) disabled:cursor-not-allowed disabled:opacity-55";

export const PRIMARY_BUTTON = `${CONTROL} border-accent-edge bg-accent text-accent-ink shadow-(--shadow-btn-accent) hover:-translate-y-px hover:bg-accent/90`;

export const SECONDARY_BUTTON = `${CONTROL} border-rule-2 bg-paper text-ink shadow-(--shadow-btn) hover:-translate-y-px hover:bg-paper-2`;

export const SMALL_BUTTON =
	"inline-flex h-8 items-center justify-center gap-1.5 rounded-input border border-rule-2 bg-paper px-2.5 font-display text-xs font-medium text-ink shadow-(--shadow-btn) transition-[background-color,color,transform] duration-(--dur-micro) hover:bg-paper-2 disabled:cursor-not-allowed disabled:opacity-55";

export const QUIET_BUTTON =
	"inline-flex h-8 items-center justify-center gap-1.5 rounded-input px-2 font-display text-xs font-medium text-muted transition-[background-color,color,transform] duration-(--dur-micro) hover:bg-paper-2 hover:text-ink";

export const SELECT_FIELD =
	"h-9 rounded-input border border-rule-2 bg-paper px-2 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-55";

export const NOTICE_ERROR =
	"rounded-input border border-error/40 bg-error-wash px-3 py-2 text-sm break-words text-error";

export const NOTICE_WARNING =
	"rounded-input border border-warning/40 bg-warning-wash px-3 py-2 text-sm text-warning";

export function syncTone(status: RepoStatus): "neutral" | "warning" | "info" {
	if ((status.behind ?? 0) > 0) return "warning";
	if ((status.ahead ?? 0) > 0) return "info";
	return "neutral";
}
