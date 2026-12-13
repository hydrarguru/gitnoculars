import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ActionButton } from "./ActionButton";
import { Icon } from "./Icon";

export interface MenuItem {
	label: string;
	icon: ReactNode;
	onSelect: () => void;
	disabled?: boolean;
	title?: string;
}

export function Menu({
	label,
	icon,
	className,
	items,
}: {
	label: string;
	icon: ReactNode;
	className: string;
	items: MenuItem[];
}) {
	const [open, setOpen] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) return;
		function closeOnOutsidePress(event: MouseEvent) {
			if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
		}
		function closeOnEscape(event: KeyboardEvent) {
			if (event.key === "Escape") setOpen(false);
		}
		document.addEventListener("mousedown", closeOnOutsidePress);
		document.addEventListener("keydown", closeOnEscape);
		return () => {
			document.removeEventListener("mousedown", closeOnOutsidePress);
			document.removeEventListener("keydown", closeOnEscape);
		};
	}, [open]);

	return (
		<div ref={rootRef} className="relative">
			<ActionButton
				className={className}
				icon={icon}
				label={label}
				trailing={<Icon name="chevron" className="size-3.5" />}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			/>
			{open && (
				<div
					role="menu"
					className="absolute right-0 top-full z-(--z-dropdown) mt-1 min-w-44 rounded-input border border-rule-2 bg-paper p-1 shadow-(--shadow-card)"
				>
					{items.map((item) => (
						<button
							key={item.label}
							type="button"
							role="menuitem"
							disabled={item.disabled}
							title={item.title}
							onClick={() => {
								setOpen(false);
								item.onSelect();
							}}
							className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left font-display text-sm text-ink hover:bg-paper-2 disabled:cursor-not-allowed disabled:opacity-55"
						>
							{item.icon}
							{item.label}
						</button>
					))}
				</div>
			)}
		</div>
	);
}
