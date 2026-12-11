# TODO

Deferred from v1, in rough priority order.

## Verification gaps

- The polling and auto-fetch wiring and the progress bar are covered only by the scheduler unit tests and typecheck; there is no DOM test runtime. Do a manual run on each platform before release, including the window-hidden and unfocused cases.
- The commit graph (lanes, chips, paging, scope toggle) and the submodules section are verified through the layout unit tests, the Bun integration tests, and typecheck only. Check the rendering and the submodule open flow by hand.
- The write-operation UI (confirmations, disabled reasons, the commit box) has no runtime test. Hook failures are covered by a POSIX `pre-commit` fixture only, and the authentication guardrail is untested against a real remote; exercise both by hand before release.
- Preferences live in the webview's `localStorage` (`gitnoculars.view`, `gitnoculars.sort`, `gitnoculars.lastRepo`, `gitnoculars.autoFetch`). Confirm they survive a relaunch under `views://` on WKWebView, WebView2, and WebKitGTK; if a platform forgets them, move them into `repos.json` behind a schema bump (roadmap A2).
- Two Electrobun paths are still guesses: the Windows "dubious ownership" error and the Linux folder picker. CI launches the app but clicks through neither flow. Record findings in `docs/electrobun-notes.md` once they surface.

## Electrobun

- Add signing and notarization configuration when releases matter; `build.mac.codesign` and `build.mac.notarize` are off. Until then, macOS downloads need `xattr -cr "/Applications/Gitnoculars.app"` before Gatekeeper lets them open.
- The release workflow ships macOS arm64 and Windows x64 only. Linux and macOS Intel artifacts are not built yet.

## Deliberately left out

- Discard, clean, reset, merge, rebase, amend, force-push, and applying or popping a stash. They can lose work or leave a conflicted repo. They would need backup refs, typed confirmation, and conflict abort handling before they could return.
- Authentication UI (git's own credential setup applies).

## Possible follow-ups

- A stash message field in the UI; the service already accepts one.
- Pushing a branch with no upstream (`--set-upstream`) as a separate, explicit action.
- A way to read `operations.log` from the app.
- `repos.json` migration chain, added with the first real shape change.
- Vitest/Playwright-style UI tests if the view logic grows beyond pure helpers.
