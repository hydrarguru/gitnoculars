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

It can also stage and unstage files, commit staged changes, pull `--ff-only`,
push, stash tracked changes, and initialise or update submodules. See
[Write operations](#write-operations) for the guardrails.

Commits render as a graph across every branch, with branch and tag chips, and
clicking one shows its diff or opens it on the web remote. Repositories with
submodules list them with their pinned commit and working state, and a submodule
can be opened as its own repository.

It cannot merge, rebase, reset, clean, discard, amend, force-push, apply or pop a
stash, or solve conflicts. Nothing in the app destroys work.

## Write operations

Gitnoculars may add to or sync a repository, never discard or overwrite work:

- Stage or unstage a single changed file.
- Commit staged changes with a message. Git's configured hooks run.
- Pull `--ff-only` (refused on a detached HEAD, without an upstream, or with
  tracked changes) or push the current branch (refused when behind its
  upstream). Both run your hooks.
- Stash tracked changes. Untracked files stay where they are, and the saved
  stash entry is named so you can find it in your terminal.
- Initialise and update submodules, refusing when a submodule has local changes.

Guardrails: no force flags, no `--amend`, no `--no-verify`; file paths must come
from a fresh status; every write, including fetch and branch switches,
serializes per repository and is logged to `operations.log` next to
`repos.json` in the app data directory (operation, arguments, and outcome, never
file contents). Pull, stash, and submodule updates
ask for confirmation before they run.

Merge, rebase, reset, clean, discard, conflict resolution, and applying or
popping a stash stay in your terminal.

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
