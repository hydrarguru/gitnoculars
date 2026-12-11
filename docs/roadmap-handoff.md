# Gitnoculars: roadmap plan and handoff

Plan for the features deferred from v1 (`TODO.md`). It extends [handoff.md](handoff.md), which still governs everything this document does not change. Section 3 lists what this plan overrides in that document. Where something is marked **verify**, check it against the repo or current Electrobun docs before relying on it.

Baseline: version 0.4.0, branch `main`.

## 1. Summary

Nine items, grouped into four phases in dependency order. The phases carry different risk. Phases A to C only read from git or from the user's own files. Phase D changes repositories, so it needs the owner's decision first (section 3). It is limited to constructive operations; the destructive set was cut (section 13).

| Phase                     | Items                                                                        | Release |
| ------------------------- | ---------------------------------------------------------------------------- | ------- |
| A. Plumbing               | Menu actions, remember last repo and sort, schema migration decision         | 0.5.0   |
| B. Live feedback          | Fetch progress streaming, background polling, untracked file diffs           | 0.6.0   |
| C. History and submodules | Commit graph viewer, read-only submodules                                    | 0.7.0   |
| D. Write operations       | Stage, commit, pull, push, stash push, submodule init and update (section 8) | 0.8.0   |

Versions follow semantic versioning: each phase adds functionality, so each is a minor bump. Patch releases cover fixes found on the way.

## 2. Current state (verified against source)

1. The Bun-to-webview channel is declared but empty: `webview: RPCSchema<{ requests: {}; messages: {} }>` in `src/shared/types.ts`, and `bun.messages` is `{}`. Menu actions, progress, and polling all need it. **Verify** the Electrobun 2.0.8 call for sending a message from Bun to the webview (`docs/electrobun-notes.md` describes requests in both directions but not messages).
2. The File menu holds only `close`. Menu clicks arrive through `ApplicationMenu.on("application-menu-clicked")`, which today handles only `open-project` (`src/bun/index.ts`).
3. The view mode is already persisted in `localStorage` under `gitnoculars.view` (`src/mainview/Overview.tsx:141`). Sort mode (`useState<SortMode>("name")`) and the selected repo (`useState` in `src/mainview/App.tsx`) are not.
4. `repos.json` is `{ schemaVersion: 1, repos: StoredRepo[] }`. `isStoreFile` rejects any other `schemaVersion`, so a file written by a newer build fails with `store_failed` instead of loading. `favourite` was added without a bump because it is optional.
5. Fetch is one blocking request. `GitRunner.run` buffers stdout and stderr and returns them at exit (`src/bun/git.ts`), so there is no streaming path.
6. Refresh runs on window focus, throttled to 30 s (`FOCUS_REFRESH_MIN_MS` in `Overview.tsx`), plus the Refresh button. `RepoDetail.tsx` refreshes on focus too.
7. `listCommits` returns a flat list of `HEAD` history only, 50 per page, using `--skip`. It carries no parents, refs, or other branches (`src/bun/commits.ts`).
8. Untracked files appear in status but have no diff. `DiffView` shows a notice with the untracked count.
9. `git status` is already parsed with `--porcelain=v2 -z`. The submodule field of each entry line is not read.
10. Every git call goes through `GitRunner.run`. Read calls set `GIT_OPTIONAL_LOCKS=0`; non-read calls set it to `1`. `GIT_TERMINAL_PROMPT=0` is always set.
11. The service has no per-repo lock. Today two concurrent calls on one repo are all reads, except fetch.

## 3. Decisions needed from the owner before Phase D

`handoff.md` says the UI "must never be able to cause data loss" (section 4) and lists the allowed git commands (section 7). Staging, commit, pull, push, and stash conflict with the command whitelist, and the submodule writes do too. Phases A to C do not.

Recommendation: ship A to C, then decide on D. Gitnoculars is a watcher; Phase D starts turning it into a git client, with new edge cases (hooks, credentials, missing identity). Keeping to the constructive tier keeps that surface small.

Questions to settle:

1. Amend anti-goal 1 to read: the UI may add to or sync a repository, but never discard or overwrite work?
2. Replace the fixed command whitelist with a per-feature whitelist kept in one module, with each entry tested?
3. Is a terminal handoff acceptable for anything beyond this tier (conflicts, discarding, rebasing)? This plan assumes yes.

If the answer to 1 is no, Phase D is dropped entirely.

Decisions taken on 2026-12-11: 1 yes, 2 yes (the whitelist lives in
`src/bun/commands.ts` with a guardrail test), 3 yes (anything beyond this tier
stays in the terminal). Phase D shipped as 0.8.0 with extra guardrails beyond
this plan: pull, stash, and submodule updates confirm first, and submodule
updates refuse a dirty submodule.

## 4. Cross-cutting rules

These apply to every item.

1. **Boundary:** each feature is a named, typed request in `src/shared/types.ts`. Never accept a free-form git argument, path, or ref from the webview that did not come from an earlier response.
2. **Paths from the webview** (untracked diff, staging, discard) must match an entry in a fresh `getStatus` for that repo. Reject anything else.
3. **Refs and hashes from the webview** must match a list the service returned (branches) or the existing `^[0-9a-f]{7,64}$` check used by `getCommitUrl` (`src/bun/service.ts:314`). Pass `--` wherever git accepts it.
4. **No shell.** Argument arrays only.
5. **Per-repo lock** (new, Phase B): serialize write operations and fetches per repo id; reads never wait. Without it, polling plus a write can race on the index.
6. **Timeouts:** keep 15 s for reads and 60 s for fetch. Writes get their own constants (hooks can be slow); never unbounded.
7. **Tests first** per `CLAUDE.md`: stub, fail on an assertion, minimum code. Unit tests for every parser and argument builder. Integration tests against temp repos with a local bare remote, using `test/helpers/temp.ts`. Run on macOS, Windows, and Linux in CI.
8. **Platform parity:** CRLF output, non-ASCII and space-containing paths, case-insensitive duplicate check, and Windows path separators must stay covered (`handoff.md` section 6a).
9. After code changes: `npx oxlint --fix`, then `npx oxfmt`; before finishing `npx oxlint --deny-warnings --format=agent`.
10. Docs: update `README.md`, `docs/electrobun-notes.md`, and `TODO.md` as each item lands; remove the TODO line when done.

## 5. Phase A: plumbing (0.5.0)

Branch: `feat/menu-actions-and-preferences`.

### A1. Native menu actions

Goal: File menu gets Add Repository…, Refresh, and Fetch All.

1. Add `webview.messages`/`bun.messages` entries in `AppRPC`, for example `menuAction: { action: "add-repo" | "refresh" | "fetch-all" }`. **Verify** the Bun-side send API and whether messages are declared under `webview.messages` (Bun sends) in this version.
2. In `src/bun/index.ts`, add the three items with `action` ids and accelerators (a bare key defaults to Command on macOS per the notes), and forward `application-menu-clicked` events for those ids to the webview. Keep `open-project` as is.
3. In the webview, subscribe once in `Overview` (and ignore the actions while `RepoDetail` is open, or make Refresh refresh the detail screen; pick one and document it).
4. Extract the handlers `handleAddRepo`, `refreshAll`, and fetch-all in `Overview.tsx` so the buttons and the menu call the same functions.

Tests: a unit test for the action-id to message mapping. The menu itself has no automated test; record a manual macOS check in `docs/electrobun-notes.md`.

Windows and Linux have no app menu today. Out of scope; the buttons remain the way in.

### A2. Remember last repo and sort order

Decision: use `localStorage`, matching the existing `gitnoculars.view` key. It adds no file format and no migration.

1. Add a small `preferences.ts` in `src/mainview/` with typed read/write helpers for `sort` and `lastRepoId` (validate stored values on read; fall back to defaults).
2. Restore the sort on `Overview` mount. Restore the last repo by id after `listRepos` returns; if the id no longer exists, clear it and show the overview.
3. Migrate the existing `loadViewMode` into the same module so there is one place.

Risk to check: **verify** that `localStorage` persists across launches under `views://` in the packaged app and under `http://localhost:5173` in dev. If it does not on WebKitGTK or WebView2, store preferences in `repos.json` instead and take the migration in A3.

Tests: unit tests for read/write with invalid and missing values.

### A3. `repos.json` schema migration

Recommendation: do not build a framework now. Nothing in this roadmap changes the shape of `repos.json` if A2 stays in `localStorage`. The real defect is narrower: a newer file fails to load with a generic error.

Minimum change when a shape change is first needed:

1. Make `RepoStore.list` parse by version: `migrations: Record<number, (file) => file>` applied in order up to `SCHEMA_VERSION`.
2. Write the migrated file back atomically (the store already writes via a temporary file and rename).
3. For a file with a version newer than the build knows, return `store_failed` with the message "This list was saved by a newer Gitnoculars", and do not overwrite it.

Tests: v1 file migrates to the next version; newer version is refused and left untouched; invalid shapes still fail.

Ship step 3 (the newer-version message) now, since it is a few lines and protects against downgrades. Add the migration chain with the first real shape change.

## 6. Phase B: live feedback (0.6.0)

Branch: `feat/fetch-progress-and-polling`.

### B1. Per-repo fetch progress

1. Add a streaming variant to the runner: `runStreaming(args, options, onStderrLine)`. Git writes progress to stderr with carriage returns, so split on `\r` and `\n`. Pass `--progress` to `git fetch` because stderr is not a terminal.
2. Parse lines like `Receiving objects:  45% (45/100)` into `{ phase, percent }`. Unknown lines are ignored. Keep the final stderr for error classification as today.
3. Add a message `fetchProgress: { id, phase, percent | null }` and `fetchDone` if the existing request response is not enough. Throttle to about 10 messages per second per repo.
4. In the UI replace the row spinner with a determinate bar when percent is known, spinner otherwise. Fetch-all shows each repo's own state, plus an overall count of finished repos.
5. Keep `fetchRepo` and `fetchAll` as the request/response API; progress is additive, so existing tests still apply.

Tests: unit tests for the progress line parser (percent, phases, CRLF, partial lines, noise); integration test that a fetch against a local bare remote emits at least one `done` and returns the same result as before.

### B2. Background polling

Goal: statuses refresh without clicking. Fetching stays manual unless the owner opts in.

1. Poll `getStatus` for all repos on a timer owned by the webview (it already knows focus and visibility). Default interval 60 s; skip while the window is hidden or unfocused, and run once on regaining focus (replacing the 30 s throttle with the same rule).
2. Never overlap: skip a tick if the previous one is still running. Use the existing `mapWithConcurrency` limit (3).
3. Optional, off by default: auto-fetch on a long interval (15 min minimum). Fetching in the background can trigger credential helpers and contend with the user's own git use, so it needs an explicit toggle stored with the other preferences (A2).
4. Reads already use `GIT_OPTIONAL_LOCKS=0`, so polling does not contend with the owner's editor on the index lock.

The v1 handoff said "no background polling"; this item overrides that rule on purpose (section 3 of this document lists it too).

Tests: unit test the scheduler as a pure function (given time, focus, in-flight flag, decide whether to run). No timers in tests.

### B3. Diff view for untracked files

Approach: read the file in the Bun process and build a unified-diff patch in memory. Do not run `git add -N` or `git diff --no-index`: the first mutates the index, the second needs `/dev/null` handling on Windows (**verify** before choosing it).

1. New request `getUntrackedDiff({ id, path })`. Resolve `path` against a fresh status; it must be an untracked entry. Join to the repo root and refuse anything that escapes it (symlinks included: `lstat`, and do not follow).
2. Cap at the existing `MAX_DIFF_BYTES` (2 MB). Binary detection: a NUL byte in the first 8 KB returns "binary file" with no content.
3. Emit a standard `new file mode` patch so `DiffView` renders it unchanged, with the `truncated` flag.
4. UI: untracked files in the changed-file list get a click-to-view action; the existing notice in `DiffView` goes away.
5. Untracked directories (git reports the directory, not its files, unless `-uall`): **verify** current status flags; list files individually or show the directory with a file count and cap.

Tests: text file, empty file, binary file, oversize file, file with spaces and non-ASCII name, CRLF content, symlink, path traversal attempt, path not in status.

## 7. Phase C: history and submodules (0.7.0)

Branch: `feat/commit-graph-and-submodules`.

### C1. Commit graph viewer

Goal: see branches and merges, not just a list.

1. **Data:** new request `getCommitGraph({ id, offset })` using `git log --all --topo-order -z --format=%H %P %an %at %D %s` (null-separated; add `%x00` between fields as `commits.ts` does). Keep `listCommits` as is until the graph replaces it, then delete it and its UI.
2. **Layout:** a pure module in `src/shared/graph.ts` that assigns each commit a lane and draws edges to parents, given the ordered commits. Input is plain data, output is `{ row, lane, edges }[]`. This is the part that needs thorough unit tests (linear history, branch and merge, octopus merge, root commits, parents outside the loaded page).
3. **Render:** SVG per row beside the commit text, fixed row height. List virtualization is needed once pages are long: **verify** that rendering several hundred rows is smooth before adding a dependency; prefer a simple windowing helper over a library.
4. **Paging:** `--skip` is stable only while history does not change. Reset the list on refresh, as `RepoDetail` does with `commitToken` today. Lanes for the next page need the open-lane state from the previous page; return it with the page or recompute from the loaded commits.
5. **Refs:** show `%D` decorations (branch, tag, HEAD) as chips. Parse defensively (`HEAD -> main, origin/main, tag: v1`).
6. **Interaction:** click a commit to see its diff. Add `getCommitDiff({ id, hash })` using `git show --no-color --no-ext-diff --format= <hash>` with the hash validation from section 4 and the existing 2 MB cap. Keep "open on web remote".
7. **Scope guard:** current-branch-only versus `--all`: add a toggle, default `--all` for the graph, since a single-line graph hides the point of the feature.

Tests: argument builder, log parser (refs, empty `%D`, multiple parents, subjects with unusual characters), layout cases above, integration test with a repo that has a branch and a merge commit.

### C2. Submodules (read-only first)

Goal: show that a repo has submodules and what state they are in. No init or update yet.

1. Parse the submodule field in porcelain v2 entries (`S<c><m><u>`), already present in the status output that `status.ts` reads. Add `submodule` info to `ChangedFile` and a count to the summary. **Verify** the exact field encoding against the git docs for `--porcelain=v2` before writing the parser.
2. A `getSubmodules({ id })` request using `git submodule status` (read-only; **verify** it needs no network).
3. Show a Submodules section on the detail screen: path, pinned commit, state (not initialised, modified, out of sync). A row can open the submodule as its own repo, using the existing `addRepo` flow with its absolute path (resolved server-side).
4. Treat dirty submodule entries as changes in the summary so counts stay honest, but do not recurse.
5. `submodule update` and `init` belong to Phase D, because they write to the working tree.

Tests: repo with an initialised submodule, an uninitialised one, a modified one, and a dirty one. Build the fixtures with local repos only (`protocol.file.allow` must be set for local submodule clones in tests; **verify** the config key for the installed git).

## 8. Phase D: constructive write operations (0.8.0)

Branch: `feat/write-operations`.

Scope is limited to operations that add to a repository or sync it and that git can undo or refuses to run when work would be lost. Discard, clean, reset, merge, rebase, and `stash pop` are out of scope (section 13). Do not start before section 3 is answered.

### Safety model

1. **Preconditions per operation** are explicit and checked in the service, with a plain reason on refusal (the way `switchBranch` already refuses a dirty tree).
2. **No force flags:** no `--force`, no `--no-verify`, no `--amend`, no `push --force`.
3. **Nothing that overwrites working-tree content.** If an operation could, it is not in this tier.
4. **Failures leave no half-finished state:** `pull --ff-only` and `push` either complete or change nothing. If git reports anything else, the service surfaces git's first error line and does not attempt recovery.
5. **Per-repo lock** from section 4 wraps every write.
6. **Hooks and prompts:** commit and push run the user's hooks. Use a longer timeout, keep `GIT_TERMINAL_PROMPT=0`, and show hook output on failure. Push over HTTPS with no credential helper fails by design; the error text should say to set one up.
7. **Audit trail:** log each write operation (repo, operation, arguments after validation) to the app's data directory so a user can see what ran. Never log file contents.

### Operations

1. Stage and unstage files: `git add -- <path>` and `git restore --staged -- <path>`; paths validated against status.
2. Commit: message required; refuse if nothing is staged; check `user.name` and `user.email` first and explain if missing.
3. Pull: `git pull --ff-only` only; refuse when no upstream or the tree has tracked changes.
4. Push: plain `git push`; refuse when behind (tell the user to pull first); `--set-upstream` only through a separate, explicit action.
5. Stash push (`git stash push`, tracked changes only, optional message). Applying or popping a stash stays in the terminal.
6. Submodule init and update (completes C2).

Tests for every operation: precondition refusal (each reason), success, path and ref validation rejects hostile input, a failing hook surfaces its output and changes nothing, and the lock serializes two concurrent calls.

## 9. Order of work and dependencies

1. A1 first: it creates the Bun-to-webview channel that B1 and B2 reuse.
2. A2 and A3 (newer-version message) in the same release; they are independent of A1.
3. B3 and B1 can be built in either order; B2 depends on A2 for its preference toggles and on the per-repo lock.
4. C1 and C2 are independent; C1 first, since C2's UI is small.
5. Phase D needs the lock and the audit log; build those before the first write operation.

Parallel work is safe only across disjoint files: A1 touches `index.ts` and `Overview.tsx`; B3 touches `diff.ts`, `service.ts`, `DiffView.tsx`; C1 adds `graph.ts` and a new view. `service.ts` and `types.ts` are shared by almost everything, so merge in order rather than in parallel there.

## 10. Suggested model and effort per phase

| Work       | Model and effort   | Why                                                                                     |
| ---------- | ------------------ | --------------------------------------------------------------------------------------- |
| A1, A2, A3 | Sonnet 5.5, medium | Small, well-bounded changes in existing patterns                                        |
| B1, B2, B3 | Sonnet 5.5, high   | Streaming and path handling need care but follow the existing runner and service shapes |
| C1         | Opus 5.5, high     | Lane layout is the one algorithmic piece                                                |
| C2         | Sonnet 5.5, medium | Parser plus a read-only view                                                            |
| Phase D    | Opus 5.5, high     | Writes to the user's repos; preconditions and hook behavior need care                   |

## 11. Acceptance per phase

Phase A:

1. File menu items trigger the same actions as the buttons on macOS.
2. After a restart, the app restores the sort and the last repo; a deleted repo falls back to the overview.
3. A `repos.json` with a newer `schemaVersion` is refused with a clear message and left unchanged.

Phase B:

1. A fetch shows live progress; fetch-all shows per-repo progress; failures still flag only the failed repo.
2. Statuses update on the poll interval while the window is focused and stop while it is hidden; no overlapping polls.
3. An untracked text file shows as an all-added diff; binary, oversize, and out-of-repo paths are handled as specified.

Phase C:

1. A repo with a branch and a merge shows the right lanes and edges, with ref chips.
2. Clicking a commit shows its diff, with truncation noted.
3. Submodules appear with the right state and open as their own repo.

Phase D:

1. Every refusal returns a reason and changes nothing.
2. A failed pull or push leaves the repo as it was.
3. No code path runs a git command outside the whitelist module.

All phases: tests, lint, and format pass on macOS, Windows, and Linux; a packaged build launches on each (as CI does today).

## 12. Known gaps in this plan

1. The Electrobun Bun-to-webview message API and `localStorage` persistence per platform are unverified (A1, A2).
2. Windows behavior for `git diff --no-index` and submodule test fixtures is unverified; B3 avoids the first by design.
3. Graph performance on very large histories is untested; paging and windowing are the planned mitigation.
4. Phase D hook and credential behavior is designed from git's documented behavior, not exercised here.
5. The two open verification gaps in `TODO.md` (Windows "dubious ownership" message, Linux folder picker) are unrelated to this plan and remain open.

## 13. Cut from scope

Discard, clean, reset, merge, rebase, and applying or popping a stash were cut from this roadmap. They can lose work or leave a conflicted repo, and the owner chose to keep the constructive tier only. They stay listed in `TODO.md` under items left out of v1. If they return, they need a backup-ref scheme, typed confirmation, conflict abort handling, and their own plan.
