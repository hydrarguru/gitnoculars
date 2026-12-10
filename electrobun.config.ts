import type { ElectrobunConfig } from "electrobun";

export default {
	app: {
		name: "Gitnoculars",
		identifier: "dev.gitnoculars.app",
		version: "0.4.0",
	},
	release: {
		baseUrl: "https://github.com/hydrarguru/gitnoculars/releases/latest/download",
	},
	build: {
		mainProcess: "bun",
		bun: {
			entrypoint: "src/bun/index.ts",
		},
		// Vite builds to dist/, we copy from there
		copy: {
			"dist/index.html": "views/mainview/index.html",
			"dist/assets": "views/mainview/assets",
		},
		// Ignore Vite output in watch mode — HMR handles view rebuilds separately
		watchIgnore: ["dist/**"],
		mac: {
			bundleCEF: false,
			icons: "icon.iconset",
		},
		win: {
			bundleCEF: false,
			icon: "assets/icon.ico",
		},
		linux: {
			bundleCEF: false,
			icon: "assets/icon.png",
		},
	},
} satisfies ElectrobunConfig;
