<div align="center">

<img src="assets/icon.png" alt="Mirrotex" width="112" height="112">

# Mirrotex

**Mirror, control, capture and record your phone — from a desktop app or straight inside your IDE.**

Android · iPhone · Web / Flutter &nbsp;|&nbsp; Windows · macOS · VS Code · Antigravity · Cursor

[![Release](https://img.shields.io/github/v/release/CodersCircle/mirrotex?color=7B45F6&label=release)](https://github.com/CodersCircle/mirrotex/releases)
[![License](https://img.shields.io/github/license/CodersCircle/mirrotex?color=7B45F6)](LICENSE)
[![Build](https://img.shields.io/github/actions/workflow/status/CodersCircle/mirrotex/ci.yml?color=7B45F6&label=build)](https://github.com/CodersCircle/mirrotex/actions)

[Download](https://mirrotex.coderscircle.in) · [Website](https://mirrotex.coderscircle.in) · [Report an issue](https://github.com/CodersCircle/mirrotex/issues)

<br>

<img src="docs/demo.gif" alt="Mirrotex demo: live mirror, screenshot to clipboard, device skin, tools" width="300">

</div>

---

## Why Mirrotex

Debugging a mobile app usually means juggling a phone, a mirroring tool, a screenshot tool and an AI chat. Mirrotex puts them in one place: plug in a device, see it live, and every capture lands on your clipboard (and in your AI agent chat) in one click.

## Desktop app (Windows / macOS)

Go to the **[download page](https://mirrotex.coderscircle.in)** or pick a file from the [latest release](https://github.com/CodersCircle/mirrotex/releases/latest):

| Platform | File | Notes |
|---|---|---|
| Windows 10 / 11 (64-bit) | [`Mirrotex-Setup.exe`](https://github.com/CodersCircle/mirrotex/releases/latest/download/Mirrotex-Setup.exe) | Installer |
| Windows 10 / 11 (64-bit) | [`Mirrotex-Portable.exe`](https://github.com/CodersCircle/mirrotex/releases/latest/download/Mirrotex-Portable.exe) | No install, just run |
| macOS — Apple Silicon (M1/M2/M3/M4) | [`Mirrotex-macOS-arm64.dmg`](https://github.com/CodersCircle/mirrotex/releases/latest/download/Mirrotex-macOS-arm64.dmg) | Open the DMG, drag to Applications |
| macOS — Intel | [`Mirrotex-macOS-x64.dmg`](https://github.com/CodersCircle/mirrotex/releases/latest/download/Mirrotex-macOS-x64.dmg) | Open the DMG, drag to Applications |

The app is not code-signed yet. **Windows:** SmartScreen → *More info* → *Run anyway*. **macOS:** right-click the app → *Open* on first launch.

---

## Phone remote — control your PC from your phone

Install the **Mirrotex Remote** app (Android APK / iOS, from [Releases](https://github.com/CodersCircle/mirrotex/releases)), open the desktop app → **More → Phone remote → Pair a new phone**, and scan the QR code. You get a live (not screenshot) view of your PC with touch control: tap, drag, two-finger scroll, right-click, on-screen keyboard and IDE shortcut keys — so you can drive your editor and AI agent from anywhere.

- **Wi-Fi and internet, automatically** — the phone tries your LAN first and falls back to the internet relay; it reconnects by itself.
- **Private** — video and input go peer-to-peer over encrypted WebRTC; the relay only passes signed signalling messages. Run your own relay from [`relay/`](relay).
- Per-phone **View only** switch, multi-monitor picker, runs from the tray when the window is closed.
- **Clipboard and files both ways**, one-tap PC screenshot, **send an APK from your PC to the phone**, saved PC list with live Online/Offline status.
- **Keep this PC awake** toggle and **Wake-on-LAN** (same network) so a sleeping PC can be woken from the phone.
- **PC to PC screen sharing** — view and control another PC from the desktop app, with clipboard, file transfer and full-screen mode.

## Mirror your IDE on your phone (plugin)

Open **More → Mirror IDE to phone** in the plugin (or run "Mirrotex: Mirror this IDE to your phone"), scan the QR with the Mirrotex phone app, and from then on the phone can watch your VS Code / Cursor / Antigravity window live whenever the IDE is open, over Wi-Fi or mobile data. It is view-only. Windows for now. Setting: `mirrotex.phoneMirror`.

## Features

| | |
|---|---|
| **Live mirror & control** | Low-latency H.264 mirroring of Android over `adb`. Operate the phone with your mouse — tap, long-press, swipe, scroll wheel, keyboard mapping. |
| **Auto device list** | Up to 10 devices appear automatically (USB and wireless). iPhone is detected too (view-only). |
| **Screenshot — full** | One click. Copied to the clipboard by default and attached to your agent chat in the IDE plugin. |
| **Screenshot — crop** | Drag a region of the screen to capture just that. |
| **Screenshot — long** | Auto-scrolls the screen and stitches a single tall image, including content that is off-screen. |
| **Screen recording for AI** | Normal video (`.webm`) **plus** an annotated storyboard and `timeline.md` listing every tap and swipe with time and coordinates — a format AI models can actually understand. |
| **Cursor mode by default** | You operate the device with a pointer. Enable **Show Taps** to render tap ripples that are baked into recordings. |
| **Clipboard history** | A horizontal strip of recent captures in both the app and the plugin. Click to copy, send to chat, reveal or delete. |
| **Web / Flutter preview** | Open `localhost:PORT` or any live domain in a phone-sized viewport. Running dev servers (React, Vite, Angular, Flutter web…) are detected automatically. |
| **Developer tools** | APK installer (split APKs supported), file manager, logcat, `adb` shell, quick controls (volume, lock, touches, stay-awake, dark mode). |
| **Device skin** | Optional phone frame with customisable colour and background gradient. |

## Install

### IDE plugin (VS Code · Antigravity · Cursor · other VS Code forks)

- **Marketplace:** search for **Mirrotex** (by Coders Circle), or run `code --install-extension mirrotex.mirrotex`, or
- **VSIX:** download [`mirrotex.vsix`](https://github.com/CodersCircle/mirrotex/releases/latest/download/mirrotex.vsix) and run
  ```bash
  code --install-extension mirrotex.vsix
  ```
  (use `antigravity-ide`, `cursor`, … for other editors).

Open the **Mirrotex** icon in the Activity Bar, or run **Mirrotex: Open in Editor** from the Command Palette.

## Requirements

| Platform | Needs |
|---|---|
| **Android** | [`adb`](https://developer.android.com/tools/releases/platform-tools) on `PATH` (or `ANDROID_HOME` set) and **USB debugging** enabled. Android 5.0+ |
| **iPhone / iPad** | [libimobiledevice](https://libimobiledevice.org/) (`idevice_id`, `idevicescreenshot`) or `pymobiledevice3`. View-only — iOS exposes no public input API. |
| **Web screenshots in the IDE plugin** | Chrome or Edge installed (used headless) |

## Usage

1. Connect a device — it shows up in the device menu (bottom-left) and mirroring starts automatically.
2. Use the top bar:
   - **Screen** – full screenshot
   - **Crop** – drag over the area to capture
   - **Long** – scroll-and-stitch capture (press **Done** to stop early)
   - **Record** – start / stop; the storyboard and timeline are generated on stop
   - **Clips** – toggle the clipboard history strip
3. The bottom bar has Back / Home / Recents, Record, Screenshot, **More** (APK installer, file manager, logcat, shell, quick controls) and **Settings**.

### Recording output

```
mirrotex-<date>-recording/
├── recording.webm      # full video
├── storyboard-1.png    # annotated contact sheet (frames + red tap/swipe markers)
├── storyboard-2.png
└── timeline.md         # time · action · coordinates for every interaction
```

### Attaching to your AI agent chat (IDE plugin)

After every capture the image is placed on the clipboard. The plugin then tries to focus your chat input and paste it.

| Setting | Description |
|---|---|
| `mirrotex.autoAttach` | Copy and attach after each capture (default `true`) |
| `mirrotex.chatFocusCommand` | Command ID that focuses your agent chat input. Leave empty to auto-detect |
| `mirrotex.autoPaste` | Paste into the focused chat automatically (default `true`) |
| `mirrotex.dataDir` | Where captures and history are stored (default `~/.mirrotex`) |

> Agent panels differ between IDEs. If auto-detect does not find yours, set `mirrotex.chatFocusCommand`; otherwise press <kbd>Ctrl/Cmd</kbd>+<kbd>V</kbd> in the chat.

**Shortcuts:** <kbd>Ctrl/Cmd</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd> then <kbd>S</kbd> = screenshot · then <kbd>R</kbd> = record.

## Architecture

```
core/      Node engine — adb / iOS / web helpers, capture storage, clipboard   (shared)
ui/        Single UI bundle (Hugeicons) — H.264 decoder, long-shot stitcher     (shared)
desktop/   Electron shell for Windows & macOS
vscode/    VS Code extension host + webview (also runs in Antigravity, Cursor…)
```

Both hosts talk to the same engine through a tiny bridge (`MX.invoke` / `MX.on`), so the app and the plugin behave identically and share one capture history in `~/.mirrotex`.

## Development

```bash
git clone https://github.com/CodersCircle/mirrotex.git
cd mirrotex
npm install

npm start              # build the UI and launch the desktop app
npm test               # unit tests (scroll-stitch + H.264 parsing)
npm run dist:win       # Windows installer  → release/
npm run dist:mac       # macOS dmg (run on a Mac)
npm run build:vsix     # IDE plugin         → mirrotex.vsix
```

Requires Node.js 20+.

## Releases & versioning

Mirrotex follows [Semantic Versioning](https://semver.org/). Releases are automated:

```bash
npm version minor            # bumps package.json and creates the v0.x.0 tag
git push --follow-tags
```

Pushing a `v*` tag runs [`release.yml`](.github/workflows/release.yml), which builds the Windows and macOS installers and the VSIX, attaches them to a GitHub Release and — when the `VSCE_PAT` secret is set — publishes the plugin to the Visual Studio Marketplace. See the [changelog](CHANGELOG.md).

## Known limitations

- iPhone mirroring is **view-only** and refresh-rate limited (screenshot polling).
- Apps that block screen capture (`FLAG_SECURE`) appear black.
- Recording a web preview is available in the desktop app; the IDE plugin supports web screenshots only.
- macOS installers are not code-signed yet.

## Contributing

Issues and pull requests are welcome. Please run `npm test` before submitting.

## License

[MIT](LICENSE) © Coders Circle
