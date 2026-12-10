# Gitnoculars

Watch many git repositories at once. Gitnoculars keeps one window over the
repos you care about so you can see what changed, what is ahead or behind, and
which branch each one is on without opening a terminal per repo.

It can fetch, switch branches, and read diffs. It cannot commit, pull, push,
merge, rebase, stash, reset, clean, stage, or discard. Nothing in the app
destroys work.

## What v1 does

- Track repositories by picking folders; the list persists between launches.
- Per repo: name, path, current branch, uncommitted changes, ahead/behind
  against upstream, and the time of the last fetch.
- Fetch one repo or all repos (three at a time).
- Switch branches (local branches, and remote-only branches as new tracking
  branches), refused when tracked changes exist.
- Browse the selected branch's commit history, 50 commits at a time, and open a
  commit's page on its web remote from the short SHA, or open the repository's
  own page in the default browser.
- Read four diffs: working tree, staged, incoming (upstream has, local lacks),
  outgoing (local has, upstream lacks). Diffs are capped at 2 MB and say so.
- Detached HEAD, missing folders, no upstream, ownership errors, and fetch
  failures each show a specific row state.

Not in v1: committing, pulling, pushing, merging, rebasing, staging, discarding,
submodules, commit graphs, authentication UI, telemetry, or auto-update.

## Requirements

- Git on `PATH`. If Git is missing the app shows a setup screen instead of
  starting the repo list.
- macOS 14+, Windows, or Linux with GTK WebKit 4.1. The app renders in the
  system webview (WKWebView, WebView2, or WebKitGTK).
- For development: Bun and [Hutch](https://docs.electrobun.dev/electrobun/guides/hutch/).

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

## Layout

```
src/bun/       main process: git runner, status parser, repo store, RPC handlers
src/mainview/  React UI
src/shared/    request/response types, path helpers
test/          unit and integration tests
docs/          handoff, Electrobun notes
assets/        icon source and generated platform icons
```

All git access goes through `src/bun/git.ts` with an argument array — never a
shell string. The app runs only these commands: `rev-parse --show-toplevel`,
`rev-parse --verify --quiet HEAD`, `status --porcelain=v2 --branch`,
`fetch --prune`, `for-each-ref`, `log` (recent commits),
`config --get remote.origin.url`, `switch` (local or `--track`), and `diff` in
its four modes. Every command has `GIT_TERMINAL_PROMPT=0`; read commands also
get `GIT_OPTIONAL_LOCKS=0`. Fetch times out after 60 s, everything else after
15 s.

The repo list is one JSON file in the platform app data directory, reached
through `Utils.paths.userData`.

## Icons

`assets/gitnoculars-icon.svg` is the source; `scripts/build-icons.sh` regenerates
`icon.iconset/`, `assets/icon.ico`, `assets/icon.png`, and the 1024 px PNG on
macOS. Packaging keys are in `electrobun.config.ts`.

## Status

Version 0.2.0. Development has been verified on macOS (window launches, RPC round
trip works, status parsing and git operations tested against real repos). The CI
matrix in `.github/workflows/ci.yml` runs tests, lint, format checks, and packaged
builds on macOS, Windows, and Linux; that matrix has not run yet in this
repository, so Windows and Linux behaviour is unverified until it does.
