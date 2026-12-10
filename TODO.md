# TODO

Deferred from v1, in rough priority order.

## Verification gaps

- Two Electrobun paths are still guesses: the Windows "dubious ownership" error and the Linux folder picker. CI launches the app but clicks through neither flow. Record findings in `docs/electrobun-notes.md` once they surface.
- Editor detection has only run on macOS. Exercise the Windows `PATH` lookup and the Linux desktop-launcher `PATH` before trusting them.
- The packaged updater has not been run against a real release yet. Tag a release, install the previous build, and confirm it downloads, restarts, and reports the new version.
- 0.2.0 has no update base URL, so it cannot discover 0.3.0. The first self-updating release needs one manual install.

## Electrobun

- The macOS File menu only closes the window. Add Add Repository…, Refresh, and
  Fetch All as menu actions by sending them from Bun to the webview.
- Add signing and notarization configuration when releases matter; `build.mac.codesign` and `build.mac.notarize` are off. Until then, macOS downloads need `xattr -cr "/Applications/Gitnoculars.app"` before Gatekeeper lets them open.
- The release workflow ships macOS arm64 and Windows x64 only. Linux and macOS Intel artifacts are not built yet.

## Features deliberately left out of v1

- Commit graph viewer.
- Staging, discarding, commit, pull, push, merge, rebase, stash, reset, clean.
- Submodules.
- Diff view for untracked files.
- Authentication UI (git's own credential setup applies).
- Background polling; refresh happens on focus and by button.

## Possible follow-ups

- Stream fetch progress per repo instead of a spinner.
- Remember the last selected repo or sort order.
- Store schema migration if `repos.json` ever changes shape.
- Vitest/Playwright-style UI tests if the view logic grows beyond pure helpers.
