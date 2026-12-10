import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info";

const TONE_CLASSES: Record<BadgeTone, string> = {
	neutral:
		"border-neutral-200 bg-neutral-100 text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
	success:
		"border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
	warning:
		"border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
	danger:
		"border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
	info: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300",
};

export function Badge({
	tone = "neutral",
	title,
	children,
}: {
	tone?: BadgeTone;
	title?: string;
	children: ReactNode;
}) {
	return (
		<span
			title={title}
			className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
		>
			<span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current opacity-60" />
			{children}
		</span>
	);
}

export function Spinner({
	label = "Loading",
	className = "",
}: {
	label?: string;
	className?: string;
}) {
	return (
		<span
			role="status"
			className={`inline-flex shrink-0 items-center text-neutral-500 dark:text-neutral-400 ${className}`}
		>
			<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.5 animate-spin">
				<circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
				<path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
			</svg>
			<span className="sr-only">{label}</span>
		</span>
	);
}
