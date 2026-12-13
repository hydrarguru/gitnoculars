import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { SortMode } from "./format";
import { Icon } from "./Icon";
import { AUTO_FETCH_INTERVAL_MS } from "./polling";
import {
	readAutoFetch,
	readButtonStyle,
	readSortMode,
	readViewMode,
	writeAutoFetch,
	writeButtonStyle,
	writeSortMode,
	writeViewMode,
} from "./preferences";
import type { ButtonStyle, ViewMode } from "./preferences";
import { QUIET_BUTTON, SECONDARY_BUTTON, SELECT_FIELD } from "./ui";

interface Settings {
	buttonStyle: ButtonStyle;
	viewMode: ViewMode;
	sortMode: SortMode;
	autoFetch: boolean;
	setViewMode: (mode: ViewMode) => void;
	setSortMode: (mode: SortMode) => void;
	setAutoFetch: (enabled: boolean) => void;
	openSettings: () => void;
}

const SettingsContext = createContext<Settings>({
	buttonStyle: "icon-text",
	viewMode: "list",
	sortMode: "name",
	autoFetch: false,
	setViewMode: () => {},
	setSortMode: () => {},
	setAutoFetch: () => {},
	openSettings: () => {},
});

export function useSettings(): Settings {
	return useContext(SettingsContext);
}

function SettingRow({ label, children }: { label: string; children: ReactNode }) {
	return (
		<label className="flex items-center justify-between gap-4 text-sm">
			{label}
			{children}
		</label>
	);
}

export function SettingsProvider({ children }: { children: ReactNode }) {
	const [buttonStyle, setButtonStyle] = useState(readButtonStyle);
	const [viewMode, setViewModeState] = useState(readViewMode);
	const [sortMode, setSortModeState] = useState(readSortMode);
	const [autoFetch, setAutoFetchState] = useState(readAutoFetch);
	const dialogRef = useRef<HTMLDialogElement>(null);

	const openSettings = useCallback(() => {
		dialogRef.current?.showModal();
		dialogRef.current?.focus();
	}, []);

	const value = useMemo<Settings>(
		() => ({
			buttonStyle,
			viewMode,
			sortMode,
			autoFetch,
			setViewMode: (mode) => {
				setViewModeState(mode);
				writeViewMode(mode);
			},
			setSortMode: (mode) => {
				setSortModeState(mode);
				writeSortMode(mode);
			},
			setAutoFetch: (enabled) => {
				setAutoFetchState(enabled);
				writeAutoFetch(enabled);
			},
			openSettings,
		}),
		[buttonStyle, viewMode, sortMode, autoFetch, openSettings],
	);

	return (
		<SettingsContext.Provider value={value}>
			{children}
			<dialog
				ref={dialogRef}
				aria-labelledby="settings-title"
				tabIndex={-1}
				onClick={(event) => {
					if (event.target === event.currentTarget) event.currentTarget.close();
				}}
				className="m-auto w-[min(28rem,calc(100vw-3rem))] rounded-card border border-rule-2 bg-paper p-0 text-ink shadow-(--shadow-card) outline-none backdrop:bg-ink/40"
			>
				<div className="p-5">
					<h2 id="settings-title">Settings</h2>
					<div className="mt-4 space-y-3">
						<SettingRow label="Buttons">
							<select
								value={buttonStyle}
								onChange={(event) => {
									const style = event.target.value as ButtonStyle;
									setButtonStyle(style);
									writeButtonStyle(style);
								}}
								className={SELECT_FIELD}
							>
								<option value="icon-text">Icon and text</option>
								<option value="icon">Icon only</option>
							</select>
						</SettingRow>
						<SettingRow label="Repository view">
							<select
								value={viewMode}
								onChange={(event) => value.setViewMode(event.target.value as ViewMode)}
								className={SELECT_FIELD}
							>
								<option value="list">List</option>
								<option value="grid">Grid</option>
							</select>
						</SettingRow>
						<SettingRow label="Sort repositories by">
							<select
								value={sortMode}
								onChange={(event) => value.setSortMode(event.target.value as SortMode)}
								className={SELECT_FIELD}
							>
								<option value="name">Name</option>
								<option value="attention">Needs attention</option>
							</select>
						</SettingRow>
						<SettingRow label={`Auto-fetch every ${AUTO_FETCH_INTERVAL_MS / 60_000} min`}>
							<input
								type="checkbox"
								checked={autoFetch}
								onChange={(event) => value.setAutoFetch(event.target.checked)}
								className="size-4 accent-accent"
							/>
						</SettingRow>
					</div>
					<div className="mt-5 flex justify-end">
						<button
							type="button"
							className={SECONDARY_BUTTON}
							onClick={() => dialogRef.current?.close()}
						>
							Close
						</button>
					</div>
				</div>
			</dialog>
		</SettingsContext.Provider>
	);
}

export function SettingsButton() {
	const { openSettings } = useSettings();
	return (
		<button
			type="button"
			className={QUIET_BUTTON}
			aria-label="Settings"
			title="Settings"
			onClick={openSettings}
		>
			<Icon name="settings" />
		</button>
	);
}
