import { BrowserWindow, Updater, Utils } from "electrobun/main";
import { join } from "node:path";
import { findGit } from "./git";
import { createAppRpc } from "./rpc";
import { GitnocularsService } from "./service";
import { RepoStore } from "./store";

const DEV_SERVER_PORT = 5173;
const DEV_SERVER_URL = `http://localhost:${DEV_SERVER_PORT}`;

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
});

const rpc = createAppRpc({
	service,
	environment: {
		gitFound: git !== null,
		gitVersion: git?.version ?? null,
		canUpdate: channel !== "dev",
	},
});

new BrowserWindow({
	title: "Gitnoculars",
	url: await mainViewUrl(channel),
	rpc,
	frame: { width: 1120, height: 780, x: 160, y: 120 },
});
