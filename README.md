# Gitnoculars

Watch many git repositories at once. Gitnoculars keeps one window over the
repos you care about so you can see what changed, what is ahead or behind, and
which branch each one is on without opening a terminal per repo.

It can fetch, switch branches, and read diffs. It cannot commit, pull, push,
merge, rebase, stash, reset, clean, stage, or discard. Nothing in the app
destroys work.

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

