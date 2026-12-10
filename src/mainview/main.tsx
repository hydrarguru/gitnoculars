import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/familjen-grotesk/500.css";
import "@fontsource/familjen-grotesk/600.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./index.css";
import App from "./App";

const platform = (window as { __electrobunPlatform?: string }).__electrobunPlatform;
if (platform === "macos") document.documentElement.dataset.titlebar = "inset";

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<App />
	</StrictMode>,
);
