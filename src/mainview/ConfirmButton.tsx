import { useEffect, useState } from "react";
import type { KeyboardEvent } from "react";
import { Icon } from "./Icon";
import type { IconName } from "./Icon";
import { PRIMARY_BUTTON, QUIET_BUTTON, SECONDARY_BUTTON, SMALL_BUTTON } from "./ui";

export function ConfirmButton({
	label,
	confirmLabel,
	title,
	icon,
	small = false,
	disabled = false,
	onConfirm,
}: {
	label: string;
	confirmLabel: string;
	title?: string;
	icon?: IconName;
	small?: boolean;
	disabled?: boolean;
	onConfirm: () => void;
}) {
	const [confirming, setConfirming] = useState(false);

	useEffect(() => {
		if (disabled) setConfirming(false);
	}, [disabled]);

	function cancelOnEscape(event: KeyboardEvent<HTMLSpanElement>) {
		if (event.key === "Escape") {
			event.stopPropagation();
			setConfirming(false);
		}
	}

	if (!confirming || disabled) {
		return (
			<button
				type="button"
				className={small ? SMALL_BUTTON : SECONDARY_BUTTON}
				title={title}
				disabled={disabled}
				onClick={(event) => {
					event.stopPropagation();
					setConfirming(true);
				}}
			>
				{icon !== undefined && <Icon name={icon} className={small ? "size-3.5" : "size-4"} />}
				{label}
			</button>
		);
	}

	return (
		<span
			role="group"
			aria-label={`Confirm ${confirmLabel}`}
			className="inline-flex flex-wrap items-center gap-1"
			onKeyDown={cancelOnEscape}
		>
			<button
				type="button"
				className={small ? SMALL_BUTTON : PRIMARY_BUTTON}
				onClick={(event) => {
					event.stopPropagation();
					setConfirming(false);
					onConfirm();
				}}
				autoFocus
			>
				Confirm {confirmLabel}
			</button>
			<button
				type="button"
				className={small ? QUIET_BUTTON : SECONDARY_BUTTON}
				onClick={(event) => {
					event.stopPropagation();
					setConfirming(false);
				}}
			>
				Cancel
			</button>
		</span>
	);
}
