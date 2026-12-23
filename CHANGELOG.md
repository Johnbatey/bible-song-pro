# Changelog

All notable changes to `Bible Song Pro` should be documented in this file.

## Unreleased

Studio parity: the dock's Bible, Songs and Media tabs, the display's lower third and auto-fit, and reference-box search now match Bible Song Pro Studio. Live Scripture is new.

### Added

- Live Scripture settings in the dock: engine, model and microphone, with the helper's state echoed back so both windows agree
- Bundled Moonshine Base model in the helper installer, so the free local engine works with no internet; Moonshine Tiny and other models stay downloadable
- Local and Cloud engines, each with its own models (Moonshine Base/Tiny, Whisper Tiny and Base, Deepgram Nova 2/Nova 3)
- Parakeet TDT 0.6B v3 as an optional local engine: 466 MB download, 640 MB on disk, opened through sherpa-onnx in the helper's main process. It is listed before it is downloaded, the download reports bytes as they arrive and can be cancelled, and a pick that cannot run falls back to the bundled model and says so
- The model list now matches Bible Song Pro Studio's: Moonshine Base first as the default, then Moonshine Tiny, Whisper Tiny (English), Whisper Tiny (multilingual), Whisper Base (multilingual) and Parakeet, with each model's licence and attribution under the picker
- Cloud usage guard: auto-stop after a set silence, and an optional per-session limit
- Headless helper mode with a tray icon, started and stopped with OBS through a bundled Lua script
- `Get the AI Helper` shortcut in the dock when the helper is not running
- Book-name completion in the Bible reference box: ghost preview, a picker with the numbered books, and chapter/verse ranges normalised on Enter
- The AI buttons in the dock's top bar: start and stop Live Scripture, open the Live Scripture HUD, and the chevron for engine, model and microphone
- A release workflow that builds the app for macOS (arm64 and Intel), Windows and Linux, the OBS Core zip, and the helper, and attaches them to a draft release

### Changed

- The Deepgram API key is no longer sent over the relay; only whether a key exists
- The helper remembers the engine, model and microphone, and pre-selects them on the next launch without starting the engine
- A fresh helper now defaults to the local engine instead of the stub
- The display's lower third is the Studio's card: rounded, lifted off the bottom of the stage, its width and corners taken from the lower third settings, its height growing with the text, and the reference under the verse
- The version bar under the reference is off by default and turned on in the theme studio, so the version reads inside the reference and the verse has the room
- Auto-fit now fits only a full-screen verse, in both directions; the lower third keeps the chosen size
- The lower third shows one background — the colour or gradient from the chrome picker, or a picture or video behind it — instead of two stacked
- The chrome media controls (Lines, FS/LT, BG/GB, colour, background type) stay on every tab and share one state with the theme studio
- `electron-builder.helper.yml` publishes to `bible-song-pro`, and the helper writes its updater files on its own channel

### Fixed

- A saved engine and model could be lost when the helper's saved settings were migrated
- The output redrew every couple of seconds, restarting the text animation, because a keepalive hello made the panel replay its whole state
- A solid lower-third background was painted with the gradient's first colour, so the card kept an old red the picker never showed
- The verse's font size snapped back to a small size after appearing, because the display's own fitted size was read back as the chosen one
- An empty font-size field was read as zero, which clamped every size and stopped the mode switch switching
- The live-control row overflowed a narrow dock; it now wraps, keeping the search tools and the prev/next arrows reachable

## Version 2.0.0

Major release focused on productizing Bible Song Pro beyond the original two-file OBS package while keeping OBS workflows central.

### Added

- Desktop app packaging for macOS, Windows, and Linux
- vMix integration with configurable connection, routing, and output controls
- In-app feedback workflow that can create GitHub issues through the bundled backend
- Song translation workflow with provider configuration and testing
- Pinned and recent Bible reference shortcuts in the workspace
- Branded platform app icons and packaging resources
- Expanded project structure with modular panel runtime files, packaging config, and release documentation

### Improved

- OBS display communication reliability and sync recovery behavior
- Host-mode state loading and settings persistence
- Packaging workflow for release artifacts and OBS zip distribution
- General maintainability through modularization of the panel runtime

### Notes

- This release is intended to be presented publicly as an OBS-first update with desktop packaging and vMix support
- Standalone output work is still in progress and is not part of the public release messaging

## Version 1.0

Initial public release.

### Added

- OBS custom dock control panel workflow
- Bible verse projection
- Song lyrics projection
- Full Screen mode
- Lower Third mode
- Auto-retrieve lyrics workflow
- Dual Bible version support
- Multi-language interface support
- Support for 50+ languages
- Support for 250+ Bible versions
- Theme support
- Song, Bible, and setlist workflows
- Background, typography, and layout controls
- Quick Actions panel

### Notes

- This release is intended for OBS-based church and live presentation workflows.
