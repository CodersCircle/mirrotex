# Changelog
## 0.2.1
- Phone remote: internet relay over plain PHP hosting (HTTP long-poll), so mobile data / other networks work without a Node server.
- Phone remote: keys panel below the screen (portrait) / beside it (landscape), TURN support.
- Website: light theme, phone-app download page with QR code.

## 0.1.4
- Desktop app: web / Flutter preview now renders at the real phone viewport (e.g. 393 px for iPhone 15) instead of a 980 px desktop-style layout.

## 0.1.3
- Faster captures: the screen name is read in the background and cached, so it no longer delays screenshots (about 1 s instead of 3-5 s).

## 0.1.2
- Capture file names now describe the open screen (e.g. `crop-of-guru-app.png`, `screenshot-of-complete-your-profile.png`).
- Chat attach fixed: VS Code Chat/Copilot, Claude Code and Antigravity.
- Desktop web preview now fills the whole phone viewport.
- Header: icons left, device name + copy-device-ID at the end; no logo in plugin.
- CI workflow; Open VSX publishing.

## 0.1.1
- Stable download file names (Mirrotex-Setup.exe, Mirrotex-Portable.exe, Mirrotex-macOS-arm64/x64.dmg), published as normal (non-draft) releases.
- Download page (docs/) for GitHub Pages.

## 0.1.0
- First release: desktop app (Windows/macOS) + VS Code / Antigravity extension.
