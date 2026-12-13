import { useEffect, useRef } from "react";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "./ui";

export function ConfirmDialog({
	open,
	title,
	confirmLabel,
	onConfirm,
	onCancel,
	children,
}: {
	open: boolean;
	title: string;
	confirmLabel: string;
	onConfirm: () => void;
	onCancel: () => void;
	children: React.ReactNode;
}) {
	const dialogRef = useRef<HTMLDialogElement>(null);

	useEffect(() => {
		const dialog = dialogRef.current;
		if (dialog === null) return;
		if (open && !dialog.open) {
			dialog.showModal();
			dialog.focus();
		}
		if (!open && dialog.open) dialog.close();
	}, [open]);

	return (
		<dialog
			ref={dialogRef}
			aria-labelledby="confirm-dialog-title"
			tabIndex={-1}
			onCancel={(event) => {
				event.preventDefault();
				onCancel();
			}}
			onClick={(event) => {
				if (event.target === event.currentTarget) onCancel();
			}}
			className="m-auto outline-none w-[min(28rem,calc(100vw-3rem))] rounded-card border border-rule-2 bg-paper p-0 text-ink shadow-(--shadow-card) backdrop:bg-ink/40"
		>
			<div className="p-5">
				<h2 id="confirm-dialog-title">{title}</h2>
				<div className="mt-2 text-sm text-ink-2">{children}</div>
				<div className="mt-5 flex justify-end gap-2">
					<button type="button" className={SECONDARY_BUTTON} onClick={onCancel}>
						Cancel
					</button>
					<button type="button" className={PRIMARY_BUTTON} onClick={onConfirm}>
						{confirmLabel}
					</button>
				</div>
			</div>
		</dialog>
	);
}
