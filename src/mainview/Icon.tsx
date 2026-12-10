const PATHS = {
	plus: "M8 3v10M3 8h10",
	refresh: "M13 3v3.5h-3.5M13 6.5A5 5 0 1 0 13.5 9",
	download: "M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10",
	trash: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5",
	external: "M9.5 3H13v3.5M13 3L7.5 8.5M11 9.5V13H3V4.5h3.5",
	back: "M9.5 3.5L5 8l4.5 4.5M5.5 8H13",
	list: "M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.5M2.5 8h.5M2.5 12h.5",
	grid: "M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z",
	branch:
		"M5 3v10M5 9.5c0-2 6-1 6-4.5M5 3a1 1 0 1 0 0 .01M5 13a1 1 0 1 0 0 .01M11 5a1 1 0 1 0 0 .01",
	folder: "M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V11.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-4" }: { name: IconName; className?: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			className={`shrink-0 ${className}`}
		>
			<path d={PATHS[name]} />
		</svg>
	);
}
