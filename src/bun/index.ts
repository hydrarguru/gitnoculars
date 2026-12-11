import { ApplicationMenu, BrowserWindow, Updater, Utils } from "electrobun/main";
import { join } from "node:path";
import { findGit } from "./git";
import { addRepoItem, fetchAllItem, menuActionFor, refreshItem } from "./menu";
import { createAppRpc } from "./rpc";
import { GitnocularsService } from "./service";
import { RepoStore } from "./store";

const DEV_SERVER_PORT = 5173;
const DEV_SERVER_URL = `http://localhost:${DEV_SERVER_PORT}`;
const PROJECT_URL = "https://github.com/hydrarguru/gitnoculars";

function installMacMenu(rpc: ReturnType<typeof createAppRpc>) {
	ApplicationMenu.setApplicationMenu([
		{
			label: "Gitnoculars",
			submenu: [
				{ role: "about", label: "About Gitnoculars" },
				{ type: "separator" },
				{ role: "hide", label: "Hide Gitnoculars" },
				{ role: "hideOthers" },
				{ role: "showAll" },
				{ type: "separator" },
				{ role: "quit", label: "Quit Gitnoculars" },
			],
		},
		{
			label: "File",
			submenu: [
				addRepoItem,
				{ type: "separator" },
				refreshItem,
				fetchAllItem,
				{ type: "separator" },
				{ role: "close", label: "Close Window" },
			],
		},
		{
			label: "Edit",
			submenu: [
				{ role: "undo" },
				{ role: "redo" },
				{ type: "separator" },
				{ role: "cut" },
				{ role: "copy" },
				{ role: "paste" },
				{ role: "selectAll" },
			],
		},
		{
			label: "Window",
			submenu: [
				{ role: "minimize" },
				{ role: "zoom" },
				{ type: "separator" },
				{ role: "bringAllToFront" },
			],
		},
		{
			label: "Help",
			submenu: [{ label: "Gitnoculars on GitHub", action: "open-project" }],
		},
	]);

	ApplicationMenu.on("application-menu-clicked", (event) => {
		const data = (event as { data?: { action?: string } }).data;
		const action = menuActionFor(data?.action);
		if (action !== null) rpc.send.menuAction({ action });
		if (data?.action === "open-project") Utils.openExternal(PROJECT_URL);
	});
}

async function mainViewUrl(channel: string): Promise<string> {
	if (channel === "dev") {
		try {
			await fetch(DEV_SERVER_URL, { method: "HEAD" });
			return DEV_SERVER_URL;
		} catch {
			// No Vite HMR server; load the built view.
		}
	}
	return "views://mainview/index.html";
}

const git = await findGit();
if (!git) {
	console.warn("git was not found on PATH; Gitnoculars will show the setup screen.");
}

const channel = await Updater.localInfo.channel();

const service = new GitnocularsService({
	gitPath: git?.path ?? null,
	store: new RepoStore(join(Utils.paths.userData, "repos.json")),
	auditFile: join(Utils.paths.userData, "operations.log"),
});

const rpc = createAppRpc({
	service,
	environment: {
		gitFound: git !== null,
		gitVersion: git?.version ?? null,
		canUpdate: channel !== "dev",
	},
});

service.setFetchNotifier({
	progress: (progress) => rpc.send.fetchProgress(progress),
	done: (done) => rpc.send.fetchDone(done),
});

if (process.platform === "darwin") installMacMenu(rpc);

new BrowserWindow({
	title: "Gitnoculars",
	url: await mainViewUrl(channel),
	rpc,
	frame: { width: 1120, height: 780, x: 160, y: 120 },
	...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset" as const } : {}),
});
