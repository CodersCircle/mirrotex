# Mirrotex — status and Mac build handoff

Repo: https://github.com/CodersCircle/mirrotex (branch `main`, latest tag `v0.3.5`). Everything is committed and pushed.
Website: https://mirrotex.coderscircle.in (Hostinger; the phone APK is served from `/app/`, desktop/plugin links point at GitHub Releases `latest`).

## HOW TO PULL AND BUILD THE MAC APP (step by step, do this first)

Needs: a Mac (Apple Silicon or Intel), Xcode Command Line Tools (`xcode-select --install`), Node.js 22 (`brew install node@22`) and git. No Apple developer account is needed; the build is unsigned.

```bash
git clone https://github.com/CodersCircle/mirrotex.git     # first time
cd mirrotex
git pull origin main                                      # next times (must be on main, tag v0.3.5 or newer)
npm ci                                                    # installs Electron 45 and native modules (nut-js)
npm test                                                  # must print "all tests passed"
npm start                                                 # run the app once and test it (see checklist below)
npm run dist:mac                                          # builds both DMGs into release/
```

- Output: `release/Mirrotex-macOS-arm64.dmg` and `release/Mirrotex-macOS-x64.dmg` (the website links to exactly these two names; do not rename them).
- Open the DMG, drag Mirrotex to Applications. Because it is unsigned: right-click the app → Open (first launch), or run `xattr -cr /Applications/Mirrotex.app`.
- If `electron-builder` complains about the x64 build on an Apple Silicon Mac, build one arch at a time: `npx electron-builder --mac --arm64 --publish never` then `--x64`.
- If `npm ci` fails on the nut-js package, run `npm ci --ignore-scripts`, then `npm rebuild`. Remote input (trackpad/keyboard from the phone) will not work without it, but the rest of the app does.
- Grant in System Settings → Privacy & Security: **Screen Recording** and **Accessibility** for Mirrotex (needed for screenshots and phone remote control). Restart the app after granting.
- Put the DMGs on the release so the website download buttons work: easiest is GitHub → Actions → "Release v0.3.5" (or the newest tag) → **Re-run failed jobs** (the macOS job was cancelled by GitHub, not a code error). If that fails, upload by hand: `gh auth login` then `gh release upload v0.3.5 release/Mirrotex-macOS-arm64.dmg release/Mirrotex-macOS-x64.dmg --clobber`. The website uses `releases/latest`, so the newest release must contain both DMGs (a later tag without DMGs breaks the Mac buttons).
- Never commit `pair-qr.png`, tokens or passwords. Do not bump the version unless you change code; if you do change code, bump `package.json` and `vscode/package.json`, run `node scripts/stamp-site.js`, commit, tag `vX.Y.Z` and push the tag.

After building, test with the checklist in "Tasks for the Mac agent" and "New in 0.3.x" below and write the results (what works / what failed) at the end of this file, then commit and push.

## What exists

| Part | Folder | Status |
|---|---|---|
| Electron desktop app (Win/Mac) | `desktop/`, `core/`, `ui/` | **0.3.5.** Windows built, installed and tested. **macOS never run on a real Mac.** |
| VS Code / Antigravity / Cursor extension | `vscode/` | 0.3.5 (VSIX in the release). Store publish (Marketplace/Open VSX) is pending: `VSCE_PAT` / `OVSX_PAT` secrets are not set; stores still show 0.1.3. |
| Phone app "Mirrotex Remote" (Flutter) | `mobile/` | Android APK **0.3.0+11** is live on the website (`/app/`). iOS ipa is built by CI but no longer advertised on the website (Android only). |
| Remote host (WebRTC, input injection) | `remote/host.js`, `remote/input.js`, `desktop/remote.js` | Works on Windows. Untested on macOS. |
| PC-to-PC viewer | `remote/client.js`, `ui/src/viewer.js` | Loopback tested on Windows. |
| PHP relay | `relay/` | Live at `https://mirrotex.coderscircle.in/relay`. |

Features done: phone remote (screen + trackpad + keyboard, clipboard and files both ways, landscape layout), keep-awake (default **on**, two power-save blockers, relay rejoin after resume), Wake-on-LAN, PC-to-PC viewing, APK push from the PC to the phone.

## Tasks for the Mac agent

1. `npm ci`, then `npm test`, then `npm run dist:mac`. Output goes in `release/`: `Mirrotex-macOS-arm64.dmg` and `Mirrotex-macOS-x64.dmg`. Signing is not configured, so the build is unsigned. Users must right-click, Open, or run `xattr -cr /Applications/Mirrotex.app`.
2. Run the app and check the basics: the window opens, the editor works, the tray icon shows, and "Phone remote" in the sheet opens.
3. **Known macOS risks to check (never tested):**
   - Screen capture needs *System Settings → Privacy & Security → Screen Recording* for Mirrotex. Without it `desktopCapturer` returns black frames.
   - Input injection (`@nut-tree-fork/nut-js`) needs *Accessibility* permission. Without it the trackpad and keys do nothing. Consider calling `systemPreferences.isTrustedAccessibilityClient(true)` and the screen-capture check in `desktop/remote.js` and showing a hint in the UI.
   - `remote/input.js` line 75: copy/paste shortcuts use `LeftSuper` on darwin. Verify Cmd+C, Cmd+V and Cmd+A from the phone.
   - `powerSaveBlocker` (keep awake) is cross-platform. Verify the Mac stays awake with the lid open.
   - `app.on('window-all-closed')` / tray behaviour: the remote should keep running in the menu bar when the window is closed.
   - Retina scaling: `pointFor()` in `desktop/remote.js` uses DIP coordinates (Windows converts with `dipToScreenPoint`). On macOS the cursor should land at the right spot at 2x scale.
4. Fix what fails, commit, bump the version in `package.json` and `vscode/package.json`, tag `vX.Y.Z` and push. The tag triggers `.github/workflows/release.yml`: desktop (windows + macos), vsix, android, ios.
5. Do not commit `pair-qr.png` (it contains a pairing secret; it is gitignored), tokens or passwords.

## New in 0.3.0 — check on macOS too
- Floating Quick Notes bubble (`desktop/float.js`, pages in `desktop/float/`): transparent always-on-top window, area / full screenshots, note editor. On macOS verify: the bubble stays above full-screen apps (may need `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`), Screen Recording permission for the screenshots, global shortcuts (Cmd+Alt+N / Cmd+Alt+A / Cmd+Alt+B) and that the clipboard image pastes (`desktop/clipboard.js` uses the Electron 45 async ClipboardItem API).
- Phone app has a "Keep PC awake" button (`awake` message on the control channel).
- Website and apps show version numbers; run `node scripts/stamp-site.js` after each release and upload `docs/`.

## STATE OF v0.3.5 (read first)
- 0.3.5: screenshots are saved to `~/Pictures/Mirrotex Notes/Screenshots` AND copied to the clipboard (`deliverPng` in `desktop/float.js`; `desktop/clipboard.js` verifies the write and falls back to `osascript` on macOS / PowerShell on Windows). Verify on macOS: clipboard paste works, Screen Recording permission, the notification appears. Bubble "Hide" is per-session; restore with Cmd/Ctrl+Alt+B, the tray menu, or relaunching.
- Versions: desktop + extension **0.3.4**, Android APK **0.3.0+11** (unchanged, live on the website). Everything is committed and pushed (tags v0.3.0 … v0.3.4).
- The Hostinger website still shows desktop **0.3.3**: `docs/` is stamped 0.3.4 in git but `docs/index.html` + `docs/version.json` have not been re-uploaded yet (manual File Manager upload, see below). Low priority.
- Last Windows build: Setup.exe for 0.3.4 was built/installed by the Windows side; macOS has never been built from 0.3.2 onward (CI job cancelled, see next bullet).

## STATE OF v0.3.2 CI (still unresolved)
- **The v0.3.2 release has NO macOS DMGs.** Release workflow run "Release v0.3.2": windows, vsix, android, ios succeeded; `desktop (macos-latest)` was **cancelled after exactly 15 minutes with no steps run** (runner never started: GitHub macOS runner problem, not a code error). v0.3.1 DMGs exist (arm64 + x64) but have the old Notes UI. Fix: GitHub → Actions → "Release v0.3.2" → **Re-run failed jobs**, or build locally with `npm run dist:mac` and upload the DMGs to the v0.3.2 release (`gh release upload v0.3.2 release/*.dmg`). The website links to `releases/latest/download/Mirrotex-macOS-arm64.dmg` / `-x64.dmg`, so those two file names must exist on the latest release.
- Do not bump the version just to retry the build; only bump if you change code.

## New in 0.3.3 / 0.3.4 — also check on macOS
- Notes images: corner-handle resize (aspect locked) and Crop (Crop button → drag handles/inside → Enter or Done, Esc cancels, Reset crop). Adding/pasting an image selects it with the Select tool.
- "Send note to phone" button (phone-arrow icon in the Notes top bar): the editor calls `fl:share` → main window `window.__mxShare(name, base64)` (defined in `ui/src/remote.js`) → sends the PNG over the existing phone file data channel. Needs a phone connected; otherwise shows a hint.
- Notes rail: Select (arrow) is the first and default tool, the rail shows the selected tool's icon in the chosen colour, colours are a 2-column grid, icons are larger everywhere (`ui/src/icons.js` scales icon sizes ×1.25).
- Editor window opens at up to 1200×960, centred in the work area of the display under the cursor (`desktop/float.js`). Verify on a MacBook screen that nothing is clipped and the rail does not scroll.

## New in 0.3.1 / 0.3.2 — also check on macOS
- Notes editor was redesigned (neutral graphite UI, left tool rail). New tools: **Text box** (drag a box, drag its corner to scale the font), **To-do** (checkbox rows, optional image), Ruled paper, handwriting font. Fonts: `"Ink Free","Segoe Print","Bradley Hand","Comic Sans MS",cursive` — on macOS "Bradley Hand" should be used; verify it looks right and text sits on the ruled lines (`desktop/float/note.html`, `LH = 36`, first rule at y=96).
- Screenshots taken while a note is open are added **onto that note** (no new note). A camera button (Ctrl/Cmd+Shift+S) saves the note as PNG into `~/Pictures/Mirrotex Notes` and copies it to the clipboard (`fl:note-shot` in `desktop/float.js`).
- Ctrl shortcuts in the editor use `e.ctrlKey || e.metaKey`; confirm Cmd works on Mac.
- Website: iPhone download card removed (Android only); download-card buttons fixed. `node scripts/stamp-site.js` stamps versions into `docs/`; the site is deployed by uploading `docs/index.html`, `docs/version.json` (site root) and `docs/app/index.html` to Hostinger by hand (the APK, 37 MB, is chunk-uploaded and joined by a one-shot `join.php`).

## Notes

- The phone pairing link is `mirrotex://pair?d=<base64url JSON>`; the host listens on LAN WebSocket port 47800 and falls back to the relay (HTTP long-poll).
- Wake-on-LAN works only on the same LAN and needs the target PC's MAC (included in the pairing link).
- Release artifacts on GitHub (v0.2.2): Windows Setup/Portable, macOS arm64/x64 DMG, `mirrotex.vsix`, `Mirrotex-Remote.apk` (CI, 70 MB universal), `Mirrotex-Remote-ios-unsigned.ipa`.
