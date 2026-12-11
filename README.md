# Gitnoculars

Watch many git repositories at once. Gitnoculars keeps one window over the
repos you care about so you can see what changed, what is ahead or behind, and
which branch each one is on without opening a terminal per repo.

Pin the repos you reach for most, open any repo in your editor, or reveal it in
the file manager. It remembers the sort order, the list or grid view, and the
last repository you opened between launches. Packaged builds update themselves
from GitHub Releases.

It can fetch, switch branches, and read diffs. Fetches show live progress per
repository, and statuses refresh every minute while the window is focused. The
header toggle can also fetch every 15 minutes for you. Untracked files open as
an all-added diff from the changed-file list.

Commits render as a graph across every branch, with branch and tag chips, and
clicking one shows its diff or opens it on the web remote. Repositories with
submodules list them with their pinned commit and working state, and a submodule
can be opened as its own repository.

It cannot commit, pull, push, merge, rebase, stash, reset, clean, stage, discard,
initialise, or update submodules. Nothing in the app destroys work.

## Requirements

- Git on `PATH`. If Git is missing the app shows a setup screen instead of
  starting the repo list.
- macOS 14+, Windows, or Linux with GTK WebKit 4.1. The app renders in the
  system webview (WKWebView, WebView2, or WebKitGTK).
- For development: Bun and [Hutch](https://docs.electrobun.dev/electrobun/guides/hutch/).

## Installing on macOS

Release builds are unsigned. After copying Gitnoculars to Applications, clear
the download quarantine flag once, then open it:

```
xattr -cr "/Applications/Gitnoculars.app"
```

Without this, macOS may report that the app is damaged and refuse to open it.

## Open in an editor

Gitnoculars looks for a code editor in this order: `GITNOCULARS_EDITOR`, then
common editors on `PATH`, then common editor app bundles on macOS. Set
`GITNOCULARS_EDITOR` to an editor executable when launching from a terminal or
in development to choose a specific one. Reveal opens the repo's folder in
Finder, Explorer, or the file manager.

## Menu commands

On macOS the File menu mirrors the toolbar: Add Repository… (Cmd+O), Refresh
(Cmd+R), and Fetch All (Cmd+Shift+R). Menu commands act on the overview, so if a
repository is open they return to it first. Windows and Linux have no
application menu; the toolbar buttons are the way in.

## Development

```
curl -fsSL https://hutch.blackboard.sh/hutch/install.sh | sh
hutch run install
hutch run dev
```

`hutch run dev` builds the Vite view, launches the app, and watches for changes.
`hutch run build:canary` produces a packaged build. The app pins Electrobun
2.0.8 in `hutch.config.ts`.

Checks:

```
bun test
npx oxlint --deny-warnings --format=agent
npx oxfmt --check .
```

The test suite runs unit tests for parsers and validation, plus integration
tests against real throwaway git repositories (bare remotes, ahead/behind,
diverged, detached HEAD, worktrees, missing paths, oversized and binary diffs).
