# Changelog
## Unreleased
- IDE plugin: **Mirror this IDE to your phone.** Pair the Mirrotex phone app from the plugin (More → Mirror IDE to phone, or the command "Mirrotex: Mirror this IDE to your phone"). From then on, whenever the IDE is open the phone can connect and watch the IDE window live (Wi-Fi or mobile data). View-only; the phone cannot type into the IDE. Shows "Phone ready / Phone watching" in the status bar. Windows only for now (macOS and Linux still to do). No phone app update needed.
## 0.3.5
- Screenshots from the bubble / Ctrl+Alt+A are now always saved to Pictures/Mirrotex Notes/Screenshots and copied to the clipboard (verified, with an OS-level fallback); a notification says where they went. The note-screenshot button does the same.
- "Hide" on the bubble only hides it for this session: it returns at the next launch, with Ctrl+Alt+B, from the tray menu, or by clicking the notification shown when hiding. Starting Mirrotex again also brings it back.

## 0.3.4
- Notes: the Select (arrow) tool is first and the default; the rail shows the selected tool's icon; larger icons throughout the Notes editor and the main app.

## 0.3.3
- Notes: images are now resizable (corner handles) and croppable (Crop / Reset crop, Enter to apply); the rail shows the icon of the selected tool in its colour; new button sends the note as a PNG to the connected phone.

## 0.3.2
- Notes: Ruled paper; text now sits on the ruled lines in a handwriting font (plain font switch: Aa); Text box tool with a draggable corner that scales the font; To-do lists with checkboxes and an optional image; square colour swatches, active tool shows its colour, pen-size wedge slider; screenshots go onto the open note instead of creating a new one; new button to save/copy a screenshot of the note itself.

## 0.3.1
- UI refresh (unslop pass): neutral graphite surfaces instead of purple-blue tint, no gradients or glows, sentence-case labels, 11px minimum text. Notes editor redesigned: one slim top bar, left tool rail (tools, colours, size), icon buttons with tooltips.

## 0.3.0
- New: floating Quick Notes bubble (always on top, drag anywhere, hover for the menu): handwritten notes, text, arrows, boxes, highlighter, and drawing on top of images and screenshots. Area and full-screen screenshots go straight into a note and onto the clipboard. Shortcuts: Ctrl+Alt+N new note, Ctrl+Alt+A area screenshot, Ctrl+Alt+B show/hide the bubble.
- Fix: screenshots were not reaching the clipboard (the clipboard API changed in Electron 45). The phone clipboard read had the same problem.
- Phone app: "Keep PC awake" button (works over mobile data through the relay). Keep-awake is on by default and the relay reconnects after the PC wakes.
- Website and apps now show version numbers.

## 0.2.1
- Phone remote (Mirrotex Remote app): live PC screen with real mouse-style gestures (tap, double-tap, two-finger right click, hold-drag, pinch zoom), natural-speed trackpad, one-row key bar plus IDE shortcuts, hardware keyboard/mouse support, full-screen mode.
- Phone remote: clipboard and file sharing both ways, send an APK from the PC to the phone, PC screenshot, saved PC list with live Online/Offline status.
- Phone remote: internet relay over plain PHP hosting (HTTP long-poll) so mobile data and other networks work without a Node server; TURN support.
- Phone remote: new portrait and landscape layouts (screen, 2-column keys, square trackpad, tools).
- New: PC to PC screen sharing (view and control another PC, clipboard, file transfer, full screen).
- New: keep-this-PC-awake toggle and Wake-on-LAN from the phone / PC (same network).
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
