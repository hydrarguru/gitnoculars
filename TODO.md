# TODO

Deferred from v1, in rough priority order.

## Verification gaps

- Run `.github/workflows/ci.yml` on the three-runner matrix and fix what breaks. Windows and Linux apps have not been launched or exercised yet.
- Verify the packaged app launches from a stable build on each OS, not just that the build succeeds. CI currently only uploads build artifacts (Linux has no display; macOS/Windows runners are headless).
- Confirm WebKitGTK renders the React UI correctly with a real repo list on Linux.

## Electrobun

- Record any further platform friction in `docs/electrobun-notes.md`. Notes that are still guesses: the Windows ownership-error path and the Linux folder-picker behaviour.
- Add signing and notarization configuration when releases matter; `build.mac.codesign` and `build.mac.notarize` are off.

## Features deliberately left out of v1

- Commit log or graph viewer.
- Staging, discarding, commit, pull, push, merge, rebase, stash, reset, clean.
- Submodules.
- Diff view for untracked files.
- Authentication UI (git's own credential setup applies).
- Background polling; refresh happens on focus and by button.
- Auto-update.

## Possible follow-ups

- Stream fetch progress per repo instead of a spinner.
- Remember the last selected repo or sort order.
- Open a repo in an external editor or reveal it in the file manager.
- Store schema migration if `repos.json` ever changes shape.
- Vitest/Playwright-style UI tests if the view logic grows beyond pure helpers.
