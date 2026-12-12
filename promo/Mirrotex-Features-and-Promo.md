# Mirrotex — Features & Promotion Kit

**Website / downloads:** https://mirrotex.coderscircle.in
**Phone app (Android APK + QR):** https://mirrotex.coderscircle.in/app/
**IDE plugin (VS Code · Cursor · Antigravity):**
- VS Code Marketplace: https://marketplace.visualstudio.com/items?itemName=mirrotex.mirrotex
- Open VSX (Cursor / Antigravity / VSCodium): https://open-vsx.org/extension/mirrotex/mirrotex
- Install by command: `code --install-extension mirrotex.mirrotex`
**GitHub (source, releases, issues):** https://github.com/CodersCircle/mirrotex

---

## One line

**Mirror and control your phone from your PC — and control your PC from your phone — right next to your code and your AI agent.**

## Short pitch (30 seconds)

Debugging a mobile app usually means juggling a phone, a mirroring tool, a screenshot tool and an AI chat window. **Mirrotex puts them in one place.** Plug in your phone, see it live on your PC, and every screenshot or recording lands on your clipboard — and straight in your AI agent's chat. Then flip it around: open **Mirrotex Remote** on your phone and drive your whole PC (editor, terminal, AI agent) from the couch, over Wi-Fi or the internet.

---

## What you get

### 1. Desktop app — Windows & macOS
- **Live phone mirror and control.** Low-latency mirroring of Android over `adb`; use the mouse to tap, long-press, swipe, scroll. iPhone is detected too (view-only).
- **Screenshots in one click.** Full screen, a dragged crop, or a **long screenshot** that auto-scrolls and stitches. Copied to the clipboard automatically.
- **Screen recording made for AI.** A normal video **plus** an annotated storyboard and `timeline.md` listing every tap and swipe with time and coordinates — a format AI models can actually understand.
- **Clipboard history.** A strip of recent captures: click to copy, send to chat, reveal or delete.
- **Web / Flutter preview.** Open `localhost:PORT` or any live site inside a real phone-sized viewport (e.g. 393 px for iPhone 15).
- **Developer tools.** APK installer (split APKs supported), file manager, logcat, `adb` shell, quick controls (volume, lock, stay-awake, dark mode).
- **Device skin.** Optional phone frame with your own colour and background gradient.

### 2. IDE plugin — VS Code, Cursor, Antigravity
- The same live phone view inside your editor, in the Activity Bar.
- Screenshots and recordings **attach to your AI chat** (VS Code Chat, Claude Code, Antigravity) without leaving the editor.

### 3. Mirrotex Remote — control your PC from your phone (Android; iOS build available, unsigned)
- **Live PC screen on your phone**, not screenshots. Touch control like a real mouse: tap = click, double-tap, two-finger tap = right click, two-finger scroll, pinch to zoom, long-press-drag.
- **Real trackpad** with natural pointer speed and Left / Middle / Right buttons.
- **Keys a phone keyboard doesn't have:** Ctrl, Alt, Shift, Win, Esc, Tab, arrows, F1–F12, copy / paste / undo, IDE shortcuts (Command Palette, Terminal, Quick Open…), Alt+Tab, Win+D and more.
- **Works with a real keyboard or mouse plugged into the phone** — it types straight into your PC and never pops up the on-screen keyboard by itself.
- **Clipboard both ways** and **file sharing both ways** (phone ⇄ PC), plus one-tap **screenshot** of the PC screen.
- **Send an APK from your PC to your phone** — build on the PC, install on the phone with one confirm tap.
- **Full-screen mode** that hides every control.
- **Saved PC list with live status** — each saved PC shows Online (Wi-Fi / Internet) or Offline.
- **Multi-monitor picker**, quality presets (Data saver / Balanced / Sharp).
- **Wi-Fi and internet, automatically.** Tries your LAN first, falls back to the internet relay, reconnects by itself.
- **Private by design.** Video and input travel peer-to-peer over encrypted WebRTC. The relay only carries small signed handshake messages. Your own relay can be hosted (source in the repo).
- **Keep-awake toggle** on the PC so it doesn't go to sleep, plus **Wake-on-LAN** from the phone (same network, if the PC's network card allows it).

### 4. PC ⇄ PC screen sharing (new)
- Pair one PC with another using the same link, then **view and control the other PC** from a window — mouse, keyboard, scroll, clipboard and file transfer.
- **Full-screen mode** that hides the toolbar; hover the top edge to bring it back.
- Saved list of connected PCs with Online / Offline status and a **Wake** button.

---

## The experience (how it feels to use)

> *"I plug in my phone and it shows up on my PC instantly — no setup screens. One click and a full or cropped screenshot is on my clipboard, ready to paste to my AI agent. For a long screen it scrolls and stitches everything for me."*

> *"I record a bug with Mirrotex and my AI agent actually understands it — it gets the video, a storyboard, and a timeline of every tap with coordinates."*

> *"I left my desk, opened Mirrotex Remote on my phone, and saw my PC live. I fixed something in my editor, asked my AI agent to continue, and sent a file from my phone to my PC — all from the couch, on mobile data."*

> *"My PC went to sleep? One tap on Wake from the same Wi-Fi, and it's back. Or I keep it awake with one toggle."*

Why people like it:
- **One tool instead of five** (mirror + screenshot + recorder + clipboard + AI attach).
- **Built for developers and AI agents**, not just for streaming a screen.
- **Free and open source**, no accounts, no subscription.
- **Private**: peer-to-peer and encrypted.

---

## Ready-to-post captions

**LinkedIn / X (English)**
> Tired of juggling a phone, a mirroring app, a screenshot tool and an AI chat? I built **Mirrotex** — mirror and control your phone from your PC (and your PC from your phone), with one-click screenshots and AI-friendly recordings that go straight to your agent's chat. Free & open source.
> 🌐 https://mirrotex.coderscircle.in
> 🔌 VS Code / Cursor plugin: https://marketplace.visualstudio.com/items?itemName=mirrotex.mirrotex
> #AndroidDev #Flutter #DevTools #VSCode #AI

**WhatsApp / Instagram (Hinglish)**
> Phone aur PC ko ek jagah jodo! 🚀 **Mirrotex** se phone ko PC par live dekho aur chalao, screenshot ek click mein clipboard aur AI chat mein, aur phone se apna PC bhi control karo — Wi-Fi ya internet par. Free hai.
> Download: https://mirrotex.coderscircle.in
> Phone app: https://mirrotex.coderscircle.in/app/

**Short tagline options**
- "Your phone and your PC, finally on the same page."
- "Mirror. Capture. Control. From desktop, IDE or phone."
- "Debug mobile apps with your AI agent — without the screenshot juggling."

---

## Honest status notes (for you, remove before posting if you like)
- Desktop app + IDE plugin: released and public.
- Phone remote: tested on Wi-Fi and over the internet (relay); **mobile-data behaviour on strict carrier networks may need a TURN server** (optional, setup guide in the repo).
- iOS app: unsigned build only (not on the App Store).
- PC ⇄ PC and Wake-on-LAN: new — PC ⇄ PC was tested PC-to-itself; Wake-on-LAN needs the same network and a PC adapter that allows it (wired is most reliable).
- Windows build is not code-signed yet: SmartScreen → *More info* → *Run anyway*.
