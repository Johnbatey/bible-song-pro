# Bible Song Pro – OBS Overlay for Bible Verses & Song Lyrics

A modern church presentation system for OBS Studio that lets you display Bible verses and song lyrics in real-time.

---

## Preview

![Preview](assets/showcase/rendered/interface-01-card.png)
![Lowerthird Mode](assets/showcase/rendered/lowerthird-card.png)
![Auto Retrieve Lyrics](assets/showcase/rendered/auto-lyrics-02-card.png)
![Languages Preview](assets/showcase/rendered/languages-card.png)

---

## Get Started

👉 Download the latest version: [Download Here](https://github.com/Johnbatey/bible-song-pro-obs/releases/latest)

👉 Watch demo: [YouTube Demo](https://www.youtube.com/watch?v=4SVs5jyYx3o)

---

## Features

- Real-time Bible verse display
- Auto-Retrieve Lyrics
- Live Scripture: projects the verse that is spoken in the room
- Real-time song lyrics presentation
- Lower third, auto-fit and reference search matched to Bible Song Pro Studio
- Clean broadcast-style UI
- Fully customizable display
- Lightweight and fast
- Works directly inside OBS Browser Source

---

## Setup (2 Minutes)

1. Open OBS Studio
2. Add `BSP_display.html` as a Browser Source in your scene
3. Add `Bible Song Pro panel.html` as an OBS custom browser dock
4. Open the panel and start controlling your live display

The King James Version, NASB, NKJV and NLT are bundled and install themselves the first
time you open the panel. The King James is public domain; NASB, NKJV and NLT ship by the
owner's decision. Any other translation you hold a licence for can be imported from
Settings and stays on your own machine. Keep the `bibles` folder next to
`Bible Song Pro panel.html`.

---

## How It Works

- `Bible Song Pro panel.html` -> Control interface
- `BSP_display.html` -> OBS output screen
- `bibles/` -> Bundled Bible versions, loaded by the control panel on first run
- Real-time sync via `BroadcastChannel` API

---

## Live Scripture

Live Scripture recognises the reference spoken in the room ("John three sixteen")
and projects it. OBS cannot open a microphone for a browser dock, so this part runs
in a small background app, the **BSP AI Helper**.

1. Install `BSP AI Helper` from the releases page — once per computer.
2. In OBS, `Tools > Scripts > +` and add `helper-app/bsp-ai-helper.lua`, then pick
   the helper app in the script's properties. OBS then starts the helper with OBS and
   stops it with OBS; it stays in the menu bar (macOS) or tray (Windows).
3. In the dock, click the chevron beside `AI` to choose the engine, the model and the
   microphone.
4. Press `AI` to start listening, and again to stop.

The **Local** engine runs on your computer and costs nothing: Moonshine Base ships
inside the helper, so it works with no internet, and Moonshine Tiny, the two Whisper
Tiny models, Whisper Base and Parakeet TDT 0.6B v3 can be downloaded from the same
popup. Parakeet is the most accurate of them and the largest — a 466 MB download,
640 MB on disk — and it runs as a second engine of its own. The **Cloud** engine uses
Deepgram with your own API key for harder book names, and has a usage guard that stops
it after silence or at a session limit. The helper remembers what you chose and never
starts listening on its own.

---

## Built for Churches

Bible Song Pro is designed to help churches and ministries present scripture and song lyrics beautifully during live streams without complex software.

---

## Demo

Watch it in action:  
[https://www.youtube.com/watch?v=4SVs5jyYx3o](https://www.youtube.com/watch?v=4SVs5jyYx3o)

---

## Download

Get the latest version here:  
[https://github.com/Johnbatey/bible-song-pro-obs/releases/latest](https://github.com/Johnbatey/bible-song-pro-obs/releases/latest)

<a href="https://github.com/Johnbatey/bible-song-pro-obs/releases/latest">
  <img src="assets/download-button.svg" alt="Download Bible Song Pro" height="132">
</a>

---

## Tech Stack

- HTML, CSS, JavaScript
- `BroadcastChannel` API
- OBS Browser Source

---

## Support

- Instagram: `https://www.instagram.com/johnsonolakotan`
- [![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Support-orange?style=for-the-badge)](https://buymeacoffee.com/johnsonolakotan)

---
## Feedback Backend

To let the in-app Feedback form create GitHub issues directly, run the bundled backend:

1. Set environment variables:
   - `GITHUB_TOKEN` = a GitHub token with issue write access
   - `GITHUB_REPO` = `Johnbatey/bible-song-pro-obs` (or another `owner/repo`)
   - Optional: `FEEDBACK_PORT` = backend port, default `8787`
2. Start the server:
   - `npm run feedback:server`
3. Start the app and use the Feedback tab. The public build uses the bundled default feedback endpoint automatically.

Health check:
- `http://127.0.0.1:8787/health`

The backend keeps the GitHub token on the server side and returns the created issue URL to the app.

---

## Feedback Worker

For public deployment without keeping your PC running, use the Cloudflare Worker in [feedback-worker](feedback-worker).

Quick path:

1. `cd feedback-worker`
2. `npm install`
3. `npx wrangler login`
4. `npx wrangler secret put GITHUB_TOKEN`
5. `npm run deploy`
6. If you change the deployed Worker in future, update the default feedback endpoint in the panel source.
   - Current deployed Worker: `https://bible-song-pro-feedback.johnbatey-bsp.workers.dev/api/github-feedback`

The Worker setup is documented in [feedback-worker/README.md](feedback-worker/README.md).

---
## License

GPL-3.0. See [LICENSE](LICENSE) for full terms.
