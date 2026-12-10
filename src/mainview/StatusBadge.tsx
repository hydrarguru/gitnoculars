import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info";

const TONE_CLASSES: Record<BadgeTone, string> = {
	neutral: "text-muted",
	success: "text-success",
	warning: "text-warning",
	danger: "text-error",
	info: "text-accent",
};

const TONE_ICONS: Record<BadgeTone, string | null> = {
	neutral: null,
	success: "M3.5 8.5l3 3 6-7",
	warning: "M8 3v6M8 12v.5",
	danger: "M4 4l8 8M12 4l-8 8",
	info: null,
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
	const icon = TONE_ICONS[tone];
	return (
		<span
			title={title}
			className={`inline-flex items-center gap-1 text-sm font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
		>
			{icon !== null && (
				<svg
					aria-hidden="true"
					viewBox="0 0 16 16"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.75"
					strokeLinecap="round"
					strokeLinejoin="round"
					className="size-3.5 shrink-0"
				>
					<path d={icon} />
				</svg>
			)}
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
		<span role="status" className={`inline-flex shrink-0 items-center text-muted ${className}`}>
			<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.5 animate-spin">
				<circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
				<path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
			</svg>
			<span className="sr-only">{label}</span>
		</span>
	);
}
