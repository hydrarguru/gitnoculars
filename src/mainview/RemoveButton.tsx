import { useState } from "react";
import type { KeyboardEvent } from "react";
import { Icon } from "./Icon";
import { useSettings } from "./settings";
import {
	DANGER_BUTTON,
	DANGER_CONFIRM_BUTTON,
	QUIET_BUTTON,
	SECONDARY_BUTTON,
	SMALL_DANGER_BUTTON,
	SMALL_DANGER_CONFIRM_BUTTON,
} from "./ui";

export function RemoveButton({
	name,
	small = false,
	onConfirm,
}: {
	name: string;
	small?: boolean;
	onConfirm: () => void;
}) {
	const [confirming, setConfirming] = useState(false);
	const iconOnly = useSettings().buttonStyle === "icon";

	function cancelOnEscape(event: KeyboardEvent<HTMLSpanElement>) {
		if (event.key === "Escape") {
			event.stopPropagation();
			setConfirming(false);
		}
	}

	if (!confirming) {
		return (
			<button
				type="button"
				className={small ? SMALL_DANGER_BUTTON : DANGER_BUTTON}
				aria-label={`Remove ${name}`}
				title={`Remove ${name}`}
				onClick={(event) => {
					event.stopPropagation();
					setConfirming(true);
				}}
			>
				<Icon name="trash" className={small ? "size-3.5" : "size-4"} />
				{!iconOnly && "Remove"}
			</button>
		);
	}

	return (
		<span
			role="group"
			aria-label={`Are you sure you want to remove ${name}?`}
			className="inline-flex items-center gap-1"
			onKeyDown={cancelOnEscape}
		>
			<button
				type="button"
				className={small ? SMALL_DANGER_CONFIRM_BUTTON : DANGER_CONFIRM_BUTTON}
				onClick={(event) => {
					event.stopPropagation();
					setConfirming(false);
					onConfirm();
				}}
				autoFocus
			>
				Confirm remove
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
