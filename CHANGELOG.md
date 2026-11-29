# Changelog

All notable changes to `Bible Song Pro` should be documented in this file.

## Unreleased

Live Scripture: microphone detection driven from the OBS dock, with a helper app that can run hidden.

### Added

- Live Scripture settings in the dock: engine, model and microphone, with the helper's state echoed back so both windows agree
- Bundled Moonshine Base model in the helper installer, so the free local engine works with no internet; Moonshine Tiny and other models stay downloadable
- Local and Cloud engines, each with its own models (Moonshine Base/Tiny, Deepgram Nova 2/Nova 3)
- Cloud usage guard: auto-stop after a set silence, and an optional per-session limit
- Headless helper mode with a tray icon, started and stopped with OBS through a bundled Lua script
- `Get the AI Helper` shortcut in the dock when the helper is not running

### Changed

- The Deepgram API key is no longer sent over the relay; only whether a key exists
- The helper remembers the engine, model and microphone, and pre-selects them on the next launch without starting the engine
- A fresh helper now defaults to the local engine instead of the stub

### Fixed

- A saved engine and model could be lost when the helper's saved settings were migrated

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
