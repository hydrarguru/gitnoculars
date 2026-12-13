import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useSettings } from "./settings";

export function ActionButton({
	icon,
	label,
	trailing,
	title,
	...rest
}: {
	icon: ReactNode;
	label: string;
	trailing?: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
	const iconOnly = useSettings().buttonStyle === "icon";
	return (
		<button
			type="button"
			title={title ?? (iconOnly ? label : undefined)}
			aria-label={iconOnly ? label : undefined}
			{...rest}
		>
			{icon}
			{!iconOnly && label}
			{trailing}
		</button>
	);
}
