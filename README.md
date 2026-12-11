# Mirrotex

Mirror, control, capture and record **Android**, **iPhone** and **web / Flutter** apps from your desktop app or straight inside **VS Code, Antigravity, Cursor** and other VS Code-based IDEs.

## Features
- **Auto device list** – plug in up to 10 phones; Android (USB / Wi‑Fi) and iPhone appear automatically.
- **Screenshot** – full screen, **crop** a region, or **long** scrolling capture (auto-scrolls and stitches). Every capture is copied to the clipboard and (in the IDE plugin) sent to your AI agent chat.
- **Recording** – normal video **plus an AI-friendly storyboard** (annotated contact sheets + `timeline.md` of taps/swipes) that models can actually understand.
- **Cursor mode by default** – you operate the phone with the mouse. Turn on *Show Taps* in Settings to draw tap markers that are baked into recordings.
- **Clipboard history** – horizontal strip of recent captures in both the app and the plugin.
- **Web / Flutter** – open `localhost:PORT` or any live domain in a phone-sized viewport (running dev servers are auto-detected).
- **Tools** – APK installer (split APKs), file manager, logcat, adb shell, quick controls.

## Requirements
- Android: `adb` (Android platform-tools) on PATH, USB debugging on.
- iPhone: [libimobiledevice](https://libimobiledevice.org/) (`idevice_id`, `idevicescreenshot`) – view-only (iOS has no public input API).
- Web screenshots in the IDE plugin: Chrome or Edge installed.

## Attaching to agent chat
After a capture the image is on the clipboard. The plugin then tries to focus your chat input and paste. Set `mirrotex.chatFocusCommand` to your agent's *focus chat* command ID if auto-detect doesn't find it.
