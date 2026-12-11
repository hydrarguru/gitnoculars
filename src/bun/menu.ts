import type { ApplicationMenuItemConfig } from "electrobun/main";
import type { MenuAction } from "../shared/types";

export const fileMenuItems = [
	{ label: "Add Repository…", action: "add-repo", accelerator: "o" },
	{ label: "Refresh", action: "refresh", accelerator: "r" },
	{ label: "Fetch All", action: "fetch-all", accelerator: "shift+r" },
] as const satisfies ReadonlyArray<ApplicationMenuItemConfig>;

export const [addRepoItem, refreshItem, fetchAllItem] = fileMenuItems;

const MENU_ACTIONS = new Map<string, MenuAction>([
	["add-repo", "add-repo"],
	["refresh", "refresh"],
	["fetch-all", "fetch-all"],
]);

export function menuActionFor(id: string | undefined): MenuAction | null {
	return (id === undefined ? undefined : MENU_ACTIONS.get(id)) ?? null;
}
