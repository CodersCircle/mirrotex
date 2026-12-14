# Mirrotex — status and Mac build handoff

Repo: https://github.com/CodersCircle/mirrotex (branch `main`, latest tag `v0.3.0`). Everything is committed and pushed.
Website: https://mirrotex.coderscircle.in (Hostinger; the phone APK is served from `/app/`, desktop/plugin links point at GitHub Releases `latest`).

## What exists

| Part | Folder | Status |
|---|---|---|
| Electron desktop app (Win/Mac) | `desktop/`, `core/`, `ui/` | Windows built, installed and tested. **macOS never run on a real Mac.** CI builds the DMGs only. |
| VS Code / Antigravity / Cursor extension | `vscode/` | 0.2.2 (VSIX in the release). Store publish is pending: the `VSCE_PAT` / `OVSX_PAT` secrets are not set. |
| Phone app "Mirrotex Remote" (Flutter) | `mobile/` | Android APK build 0.2.1+10 on the website. iOS ipa is unsigned (CI only). Not tested on iOS. |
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

## Notes

- The phone pairing link is `mirrotex://pair?d=<base64url JSON>`; the host listens on LAN WebSocket port 47800 and falls back to the relay (HTTP long-poll).
- Wake-on-LAN works only on the same LAN and needs the target PC's MAC (included in the pairing link).
- Release artifacts on GitHub (v0.2.2): Windows Setup/Portable, macOS arm64/x64 DMG, `mirrotex.vsix`, `Mirrotex-Remote.apk` (CI, 70 MB universal), `Mirrotex-Remote-ios-unsigned.ipa`.
