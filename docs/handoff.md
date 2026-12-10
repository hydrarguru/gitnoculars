# Gitnoculars: build handoff

A local desktop app for macOS, Windows, and Linux that watches many git repositories at once and lets you do a few safe things to them. You are building v1 from scratch in this folder. Everything you need to plan the work is below. Where something is marked **verify**, check the current docs before relying on it.

## 1. Intent

The owner works on many projects, nearly all in git. They lose track of three things: what has changed locally, whether a repo has the latest remote changes, and which branch each repo is on. Gitnoculars answers those at a glance and lets them fetch, switch branches, and read diffs without opening a terminal per repo.

## 2. Goals

1. Register repos by picking their folders; persist the list.
2. Show one row per repo: name, path, current branch, uncommitted-change count, ahead/behind versus upstream, time of last fetch.
3. Fetch one repo or all repos.
4. Switch branch (local branches, plus remote-only branches as new tracking branches).
5. View diffs: working tree, staged, incoming (upstream has, local lacks), outgoing (local has, upstream lacks).
6. An original app icon: a pair of binoculars with a git-branch motif (see section 10).
7. Runs on macOS, Windows, and Linux with identical behaviour (see section 6a).

## 3. Non-goals (v1)

- `pull`, `merge`, `rebase`, `commit`, `push`, `stash`, `reset`, `clean`, or any history-rewriting command.
- Staging or discarding changes from the UI.
- A commit log or graph viewer.
- Git on Windows via WSL paths (`\\wsl$\...`). Only repos reachable through a native Windows path and a native Windows `git` are supported.
- Authentication UI. Git's own credential setup (SSH agent, keychain helper) is used as-is.
- Any network service, account, telemetry, or auto-update.

## 4. Anti-goals

- The UI must never be able to cause data loss. A feature that can discard or overwrite work is a failure even if it works.
- The UI must never send free-form git commands to the main process (section 7).
- No heavyweight stack: no database, no ORM, no state-management library beyond what the UI framework ships with.

## 5. Decisions already made

| Area | Decision |
|---|---|
| Shell | [Electrobun](https://blackboard.sh/electrobun/docs/) (Bun main process + system webview). The owner wants to evaluate it, so note friction you hit in `docs/electrobun-notes.md`, especially per-platform problems. |
| Platforms | macOS, Windows, Linux. If Electrobun cannot deliver one of them acceptably, stop and report it with evidence; do not silently drop a platform or switch framework. |
| Language | TypeScript throughout. |
| UI | React + TypeScript, started from an Electrobun template. **Verify** which templates exist (`bunx electrobun init`). |
| Git access | Shell out to the system `git` with `Bun.spawn` and an argument array. No git library. |
| Storage | One JSON file of repo paths in the app's data directory. No database. |
| Diff rendering | An existing library (`diff2html` suggested) rather than a hand-written renderer. |
| Refresh | Status reloads on window focus and on a manual refresh button. No background polling. |
| Name | Gitnoculars. Folder: `/Users/heneng/Desktop/repos/gitnoculars`. |

Facts gathered from a documentation search, not yet confirmed against the repo: init is `bunx electrobun init`, dev run is `bun start`, config lives in `electrobun.config.ts`, windows load `views://<view>/index.html`, and the Bun-side API is imported from `electrobun/bun`. **Verify** all of these, and read the docs for how the Bun process and the webview call each other (RPC). The builder owns that design.

## 6. Architecture

Two sides, one typed boundary.

- **Main process (Bun):** owns the repo list file, runs git, parses output, enforces every safety rule. The only place that touches the filesystem or spawns processes.
- **Webview (React):** renders state and sends typed requests. Holds no paths it did not receive from the main process.
- **Boundary:** a small set of named, typed requests and replies (section 7). Define the types once in a shared module imported by both sides.

Suggested layout (adjust to the template):

```
src/
  main/        git runner, status parser, repo store, request handlers
  ui/          React app
  shared/      request/response types
test/
  unit/        parsers, validators
  integration/ real temp repos
docs/
  handoff.md
  electrobun-notes.md
```

## 6a. Cross-platform

Electrobun's [docs](https://framework.blackboard.sh/electrobun/guides/cross-platform-development/) describe the system webview per OS as WKWebView (macOS), WebView2 (Windows), and WebKitGTK (Linux), with an optional bundled Chromium (CEF). They also say builds must be produced on each target OS. Two Electrobun doc pages disagreed on Windows status (beta versus unlisted), and third-party notes claim WebKitGTK has gaps. None of that was confirmed against the repo. **Verify first**, as part of step 1 of the build order: current platform status, how Windows and Linux builds and packaging work, and whether a plain React UI renders correctly in WebKitGTK. Record the findings in `docs/electrobun-notes.md`.

Rules the code must follow so one codebase works everywhere:

1. **Git binary:** resolve `git` from `PATH` at startup. If absent, show a blocking "Git not found" screen with install guidance; do not crash. On macOS, the Xcode shim at `/usr/bin/git` may prompt to install command-line tools; treat a non-zero `git --version` as "not found".
2. **Paths:** store and compare the top-level path exactly as `git rev-parse --show-toplevel` returns it, normalized (forward-slash from git on Windows; resolve to the platform form only when handing to the OS). Compare case-insensitively on macOS and Windows for the duplicate check, case-sensitively on Linux.
3. **Data directory:** use the platform's per-user app data location (macOS Application Support, Windows `%APPDATA%`, Linux `$XDG_CONFIG_HOME` or `~/.config`). Prefer whatever Electrobun exposes; **verify** its API.
4. **Folder picker:** use Electrobun's native dialog; **verify** it is available on all three platforms.
5. **Environment:** the `GIT_TERMINAL_PROMPT=0` and `GIT_OPTIONAL_LOCKS=0` variables are passed to the child process explicitly, not set in the global environment.
6. **Output encoding:** run git with `-c core.quotepath=off` and decode output as UTF-8 so non-ASCII filenames display correctly on every OS.
7. **Line endings:** `\r\n` in git output (Windows) must parse the same as `\n`. Prefer NUL-terminated output (`-z`) for status.
8. **Ownership errors:** git's "dubious ownership" refusal (common on Windows and Linux with shared folders) is shown as a specific, actionable per-repo error, not a generic failure.
9. **FETCH_HEAD mtime** works on all three; if it is missing, show "never".
10. **Shortcuts and chrome:** use platform-appropriate modifier keys (Cmd versus Ctrl) and window controls; do not hard-code macOS conventions.

## 7. Main-process contract

### Requests

| Request | Effect |
|---|---|
| `addRepo(path)` | Validate, normalize, persist. |
| `removeRepo(id)` | Remove from the list only. Never touches disk contents. |
| `listRepos()` | Return stored repos. |
| `getStatus(id)` | Branch, upstream, ahead/behind, changed-file counts. |
| `fetchRepo(id)` | `git fetch --prune` on the default remote(s). |
| `fetchAll()` | `fetchRepo` for every repo, 3 at a time. Per-repo results. |
| `listBranches(id)` | Local branches, plus remote branches with no local counterpart. |
| `switchBranch(id, branch)` | Switch, subject to the rules below. |
| `getDiff(id, mode)` | `mode` is `working`, `staged`, `incoming`, or `outgoing`. |

### The only git commands the app may run

```
git rev-parse --show-toplevel
git status --porcelain=v2 --branch
git fetch --prune
git for-each-ref (local and remote branches)
git switch <local branch>
git switch --track <remote branch>
git diff / git diff --cached
git diff HEAD...@{upstream}      (incoming)
git diff @{upstream}...HEAD      (outgoing)
```

### Safety rules (non-negotiable)

1. No shell. Always an argument array; never string interpolation.
2. `branch` passed to `switchBranch` must exactly match an entry returned by `listBranches` for that repo; reject anything else. Pass `--` where git accepts it.
3. Repo identity is resolved from the stored list by id. The webview never supplies a filesystem path after `addRepo`.
4. Refuse `switchBranch` when the working tree has tracked changes (modified, staged, or conflicted). Untracked files do not block. Return a clear reason, not a raw git error.
5. Environment for every git call: `GIT_TERMINAL_PROMPT=0` (a missing credential must fail, not hang) and `GIT_OPTIONAL_LOCKS=0` for read commands (don't contend with the owner's editor on the index lock).
6. Timeout each call (60 s for fetch, 15 s for everything else). A timed-out repo reports an error row; it never blocks other rows.
7. Cap diff output (2 MB). Return a truncated flag so the UI can say so.
8. Add `--no-color --no-ext-diff` to diffs so the output is parseable and no external tool runs.

## 8. Behaviour and edge cases

- **Add:** reject paths that are not inside a git work tree; store the top-level path from `rev-parse`; reject duplicates (same top-level path).
- **Missing path** (moved or deleted): row shows "not found" with a remove action; other rows unaffected.
- **No upstream:** show the branch, mark ahead/behind as "no upstream" rather than 0/0.
- **Detached HEAD:** show the short commit as the branch label, flagged as detached.
- **Never fetched:** last-fetched time is derived from the mtime of `.git/FETCH_HEAD`; if absent, show "never".
- **Fetch failure** (offline, auth): per-repo error text on the row; fetch-all continues.
- **Worktrees and submodules:** a worktree path works as a normal repo; submodules are ignored in v1.
- **Untracked files:** counted and listed in status; they have no diff view in v1.
- **Binary files:** diff shows "binary file changed", not content.
- **Status parsing:** use the `# branch.head`, `# branch.upstream`, `# branch.ab` headers and the `1`, `2`, `u`, `?` entry lines of porcelain v2.

## 9. UI

- **Overview:** a table or card list of repos, sortable by name and by "needs attention" (behind, dirty, or error first). A header with "Add repo", "Fetch all", "Refresh". Spinner per row while a request is in flight.
- **Repo detail:** opens from a row. Branch picker (disabled with the reason when the tree is dirty), changed-file list, diff tabs (Working, Staged, Incoming, Outgoing), Fetch button.
- Keyboard accessible, visible focus, readable in light and dark system appearance.
- Empty state for "no repos yet" with a clear Add action.

## 10. Icon

Original artwork, not a trace of an existing logo. Binoculars with a git-branch fork inside one or both lenses. Deliver the SVG source in the repo and whatever formats Electrobun's packaging needs per platform (`.icns` for macOS, `.ico` for Windows, PNG sizes for Linux; **verify** the required formats and config keys). It must stay legible at 16 px.

## 11. Quality bar

- **Tests first.** Stub, watch the test fail on an assertion, then write the minimum to pass.
- **Unit tests:** status parser (each entry type, no-upstream, detached, rename lines), branch-name validator, argument builders, dirty-tree refusal rule.
- **Integration tests** against real throwaway repos created in a temp dir, including a local bare repo as the "remote" to produce ahead, behind, and diverged states, plus a missing path, no upstream, and detached HEAD. Run with `bun test`.
- **Cross-platform tests:** include paths with spaces and non-ASCII characters, CRLF output parsing, the case-insensitive duplicate check, and the missing-`git` screen. Run the whole suite in CI on macOS, Windows, and Linux runners (a build matrix), since Electrobun builds natively per OS.
- Assert behaviour, not implementation. Delete assertions that still pass when the requirement is reversed.
- Lint and format: `npx oxlint --fix`, then `npx oxfmt`. Before finishing: `npx oxlint --deny-warnings --format=agent`.

## 12. Project conventions

- Self-explanatory code: clear names, small functions. Comment only to explain why something non-obvious exists, never what the code does. No inline TODOs; use `TODO.md` at the root.
- Documentation lives in `docs/`; `README.md`, `TODO.md`, `LICENSE`, `CHANGELOG.md`, `CONTRIBUTING.md` stay at the root.
- Branches: `<type>/<short-kebab-description>` with type one of `feat`, `fix`, `chore`, `refactor`, `docs`, `ci`, `style`, `test`.
- Semantic versioning; start at `0.1.0`.
- Commit messages and PR descriptions describe the work only: concise list of what changed. No credits or mentions of AI tooling anywhere.
- Prefer the smallest coherent change. Don't add options, abstractions, or dependencies nobody asked for.

## 13. Build order

1. Scaffold the Electrobun + React app from a template; confirm `bun start` opens a window. Initialize git, commit. Then confirm the same scaffold launches and renders on Windows and Linux, do the verification in section 6a, and write up `docs/electrobun-notes.md`. If a platform is blocked, stop and report.
2. Shared request/response types and the boundary between Bun and the webview, proven with one round trip.
3. Git runner (argument array, env, timeout) with tests against a temp repo.
4. Status parser and `getStatus`, test-first.
5. Repo store (JSON file) with `addRepo`, `removeRepo`, `listRepos` and their validation.
6. Overview screen showing live status per repo, refresh on focus.
7. `fetchRepo` and `fetchAll` with concurrency limit and per-repo errors.
8. `listBranches` and `switchBranch` with every safety rule and the dirty-tree refusal.
9. `getDiff` for all four modes, size cap, and the diff view.
10. Repo detail screen tying it together.
11. Icon, per-OS packaging, and a CI build matrix (macOS, Windows, Linux) that runs tests and produces a packaged build on each.
12. `README.md`, `docs/electrobun-notes.md`, and a `TODO.md` of anything deferred.

## 14. Acceptance

The build is done when all of these hold:

1. Adding a folder that is not a git repo is rejected with a clear message.
2. A repo that is behind, ahead, diverged, dirty, on a detached HEAD, or without an upstream each shows the right state.
3. Fetch-all with one unreachable remote completes the other repos and flags the failed one.
4. Switching branch on a dirty tree is refused with a reason and changes nothing; on a clean tree it succeeds, including creating a tracking branch from a remote-only branch.
5. All four diff modes show the correct changes; an oversized diff shows the truncation notice.
6. No code path runs a git command outside the whitelist in section 7.
7. Tests, lint, and format checks pass on macOS, Windows, and Linux; the app launches from a packaged build on each.
8. With `git` removed from `PATH`, the app shows the "Git not found" screen instead of failing.

## 15. Left to the builder

Electrobun RPC design, the exact layout and styling of the UI, which diff library to use, JSON file location and schema versioning, and the icon artwork details. Record notable Electrobun findings in `docs/electrobun-notes.md`.
