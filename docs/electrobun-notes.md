# Electrobun notes

Findings from building Gitnoculars. Verified against installed tooling and the
current docs at <https://docs.electrobun.dev>.

## Versions in use

| Piece                 | Version                                              | Source                                                      |
| --------------------- | ---------------------------------------------------- | ----------------------------------------------------------- |
| Electrobun            | 2.0.8                                                | pinned in `hutch.config.ts`, template `react-tailwind-vite` |
| Hutch                 | 0.31.0                                               | `hutch --version` after install                             |
| Bundled Bun toolchain | 1.4.4                                                | installed by Hutch on first run                             |
| Template              | `react-tailwind-vite` (React 18, Tailwind 4, Vite 7) | `hutch electrobun init --template=react-tailwind-vite`      |

## Getting started (current commands)

The handoff's older commands no longer match Electrobun 2.x. What works today:

```
curl -fsSL https://hutch.blackboard.sh/hutch/install.sh | sh   # installs ~/.hutch/bin/hutch
hutch electrobun init <name> --template=react-tailwind-vite
cd <name>
hutch run install
hutch run dev
```

- `bun start` is gone. The template's `hutch.config.ts` defines `start`, `dev`,
  `dev:hmr`, `build`, and `build:canary` tasks.
- `bunx electrobun init` is still documented, but it failed here with
  `hutch: refusing to claim an unmarked Hutch home...` after a partially written
  `~/.hutch` cache. Removing the fresh cache and installing Hutch through the
  official script fixed it. Record: the npm bootstrap and a concurrently
  installed global Hutch can collide on the Hutch home.
- `hutch run dev` builds and launches, then watches. It takes about 5 seconds
  from cold start.
- The template warns `macOS icon source not found: <project>/icon.iconset` until
  an icon exists; the dev build still launches.

## Project layout

```
src/bun/index.ts        Bun main process (windows, native APIs, RPC handlers)
src/mainview/           webview UI (React + Tailwind + Vite)
electrobun.config.ts    app identity, entrypoints, per-OS build options
hutch.config.ts         scripts, exact Electrobun pin, install tasks
hutch.lock              Hutch's lockfile (Hutch's built-in resolver)
```

Views are copied into the bundle and load from `views://mainview/index.html`.
In dev with HMR the window loads `http://localhost:5173` instead; the template's
`getMainViewUrl` probes the Vite server when `Updater.localInfo.channel()` is
`dev`.

## RPC

Both sides use one shared, typed schema. The Bun side builds the handler set with
`defineElectrobunRPC<Schema, "bun">("bun", { handlers })` and passes the result
as `rpc` to `new BrowserWindow(...)`. The webview instantiates the mirror:

```
new Electroview({ rpc: defineElectrobunRPC<Schema, "webview">("webview", { handlers: {} }) })
```

Requests declared under `bun.requests` are callable from the webview as
`rpc.request.<name>(params)`; requests declared under `webview.requests` are
callable from Bun. The default per-request timeout is 1000 ms, so long git calls
need a larger `maxRequestTime` (Gitnoculars sets it per request).

Fire-and-forget messages follow the same schema split, and the declaration
names the side that _handles_ the message. A message the webview handles goes
under `webview.messages`; Bun sends it with `rpc.send.<name>(payload)` on the
object returned by `defineElectrobunRPC`, which `BrowserView` wires to the
window's transport (`api/sdks/main/core/BrowserView.ts`, `initializeRpcTransport`).
The webview handles it by passing `messages` to `Electroview.defineRPC`:

```
// mainview
const rpc = Electroview.defineRPC<AppRPC>({
  handlers: { requests: {}, messages: { menuAction: ({ action }) => ... } },
});
new Electroview({ rpc });

// bun
rpc.send.menuAction({ action });
```

`app-menu` events arrive on `ApplicationMenu.on("application-menu-clicked")`
with the original action id decoded into `event.data.action`; the SDK's action
scope prefixes and strips its own encoding, so menu ids are compared literally.

## Native APIs used

- `Utils.openFileDialog({ canChooseDirectory: true, canChooseFiles: false,
  allowsMultipleSelection: true })` returns absolute directory paths.
- `Utils.paths.userData` resolves to the per-user app data directory namespaced
  by app identifier and installed root name. The base directory is
  `~/Library/Application Support` on macOS, `%LOCALAPPDATA%` on Windows, and
  `$XDG_DATA_HOME` (or `~/.local/share`) on Linux. Gitnoculars stores
  `repos.json` there.
- `Utils.showMessageBox` is available for blocking dialogs; Gitnoculars only
  needs it indirectly through the git-not-found screen, so it is not used yet.
- `Utils.showItemInFolder(path)` reveals a folder in Finder, Explorer, or the
  Linux file manager. `Utils.openPath(path)` opens a path with its default
  application; Gitnoculars uses the reveal call for the file-manager action.
- Opening an editor has no native helper. `src/bun/editor.ts` resolves
  `GITNOCULARS_EDITOR`, then well-known editor commands on `PATH`, then macOS
  app bundles, and spawns the editor detached from the app.

## Native macOS chrome

`src/bun/index.ts` installs a native application menu on macOS with
`ApplicationMenu.setApplicationMenu`. The app menu carries `about`, `hide`,
`hideOthers`, `showAll`, and `quit`; File closes the window; Edit and Window use
Electrobun's native roles. `role: "about"` maps to
`orderFrontStandardAboutPanel:` in `libNativeWrapper` and shows the bundle icon,
name, and version. Menu accelerators are Electron-style strings, and a bare key
defaults to Command on macOS.

The window uses `titleBarStyle: "hiddenInset"` on Darwin only, which keeps the
traffic lights while letting the webview draw under the titlebar. The view
reserves `--titlebar-inset` (28 px), renders a drag strip in that space, and
reads `window.__electrobunPlatform` before React renders to enable the inset.
Windows and Linux keep their native titlebar.

The File menu carries Add Repository…, Refresh, and Fetch All beside Close
Window. Clicks are forwarded to the webview as a `menuAction` message (see RPC
above); the webview subscribes once in `App` and runs the same functions as the
toolbar buttons in the overview. Because the overview is where those functions
live, a menu command while a repository is open first returns to the overview
and clears the remembered last repository, the same as the Back button.

Accelerators are Electron-style strings (`o`, `r`, `shift+r`); the native
rendering of the modifier glyphs is not covered by automated tests. Manual
macOS check for each release: press each of Cmd+O, Cmd+R, and Cmd+Shift+R from
the overview and confirm it matches the toolbar button, then open a repository
and repeat once to confirm the app returns to the overview first.

## Updates

Electrobun 2.0.8 ships the updater in the packaged runtime. `release.baseUrl`
in `electrobun.config.ts` points at the GitHub Releases latest-download
redirect, which the updater docs list as a supported stable host:

```
release: {
  baseUrl: "https://github.com/hydrarguru/gitnoculars/releases/latest/download",
}
```

Hutch writes the update manifest, checksum, and compressed bundle to
`artifacts/`. Gitnoculars' release workflow uploads the whole directory, so the
manifest and bundle land on the same release. The updater needs the manifest,
the `.tar.zst` bundle, and any patch files published together; publishing only
the DMG or installer leaves packaged apps unable to update.

`Updater.localInfo.channel()` returns `dev` for a development build and the
updater never reports an update on that channel. The app exposes an
`AppEnvironment.canUpdate` flag and only checks in stable or canary builds.
`src/bun/rpc.ts` checks, downloads, and reports `updateReady`; the view shows a
restart banner and calls `applyUpdate()`.

The updater uses GitHub's `/releases/latest/download` redirect, so canary
releases cannot update through it. Canary builds need a static host with an
unversioned base URL before they can self-update.

## Platform status

The current cross-platform guide lists macOS 14+ (WKWebView), Windows x64 and
ARM64 (WebView2), and Linux x64 and ARM64 (GTK WebKit 4.1). The guide no longer
marks Windows as beta. Builds are produced on the target OS; same-OS
cross-architecture builds are supported for Bun main processes.

Linux runtime packages documented for GTK builds: `libgtk-3-0`,
`libwebkit2gtk-4.1-0`, `libayatana-appindicator3-1`, `librsvg2` (Debian/Ubuntu).

The CI matrix (`.github/workflows/ci.yml`) now builds and launches the packaged
app on all three runners, so the platform claim is exercised rather than
assumed:

- macOS: `open` the built `.app` and assert the launcher process is still alive
  after 10 seconds.
- Windows: `Start-Process` the built `launcher.exe` and assert it is still
  running after 15 seconds.
- Linux: run the built installer under Xvfb, start the installed app, wait for a
  window titled `Gitnoculars`, and screenshot the X root. CI asserts the
  screenshot has more than 64 unique colours, which is enough to catch a blank
  or missing WebKitGTK render. The screenshot is uploaded as the
  `gitnoculars-linux-render` artifact.

The Linux run seeds `repos.json` in `$XDG_DATA_HOME/dev.gitnoculars.app/stable`
with the checkout as its only repository, so the captured window shows a real
repo row: branch, change count, ahead/behind, and fetch time all rendered.

## Icons and packaging

`electrobun.config.ts` icon keys:

```
build.mac.icons: "icon.iconset"   // .iconset directory, or a .icon from Icon Composer
build.win.icon: "assets/icon.ico" // .ico or .png (Hutch converts PNG)
build.linux.icon: "assets/icon.png"
```

macOS `.iconset` needs 16, 32, 128, 256, and 512 px PNGs plus @2x variants.
`iconutil` converts the set. `actool` (for `.icon`) needs full Xcode.

Gitnoculars ships `assets/gitnoculars-icon.svg` as the icon source. The
committed formats (`icon.iconset/`, `assets/icon.ico`, `assets/icon.png`) are
generated by `scripts/build-icons.sh`. That script uses macOS `qlmanage` to
rasterize the SVG and ImageMagick to resize and build the ICO; ImageMagick's own
SVG renderer dropped gradients and fills in this icon, so `qlmanage` is used for
the first render. Regenerate on macOS and commit the results.

Apps are unsigned in development. `build.mac.codesign` and
`build.mac.notarize` default off; keeping them off avoids requiring signing
credentials for local builds.

Unsigned macOS downloads open with the quarantine flag, and Gatekeeper reports
the app as damaged instead of offering the usual right-click Open override.
Clearing the flag once fixes it:

```
xattr -cr "/Applications/Gitnoculars.app"
```

Signing and notarizing the release removes this step. The Electrobun
code-signing guide documents the Developer ID and App Store Connect credentials
needed.

## Friction log

- The Linux artifact in `build/stable-linux-*/Gitnoculars` is a self-extracting
  installer, not a runnable bundle. Its `bin/launcher` installs the app under
  `$XDG_DATA_HOME/<identifier>/<channel>/app/<AppName>`, writes a `.desktop`
  shortcut and an uninstaller, starts the installed app, and exits. The app is
  a separate process, so a smoke test must wait for the window rather than
  watch the installer's PID.
- Rendering on a headless Linux runner needs Xvfb plus `dbus-run-session`, and
  WebKitGTK needs software rendering: `WEBKIT_DISABLE_COMPOSITING_MODE=1`,
  `WEBKIT_DISABLE_DMABUF_RENDERER=1`, `LIBGL_ALWAYS_SOFTWARE=1`.
- Interactive `hutch electrobun init` requires a TTY; the non-interactive form
  needs `--template=<name>`. There is no `init --help`, and unknown options fail
  with an opaque `UnknownInitOption`.
- `hutch electrobun init` always needs network access; templates are not cached.
- Hutch never runs package lifecycle scripts. Dependencies that need
  `postinstall` (native modules) cannot be installed without selecting an
  external package manager in `hutch.config.ts`. Gitnoculars keeps to pure-JS
  dependencies, so this is not an issue.
- Dev builds print the macOS icon warning on every launch until an icon exists.
- The generated `.hutch/` devkit carries the TypeScript config and the browser
  aliases; it is generated, gitignored, and rebuilt by `hutch electrobun
  prepare` (which `dev` and `build` run implicitly).
