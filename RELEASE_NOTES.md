# Bible Song Pro - Live Scripture (Unreleased)

## Release Summary

Live Scripture listens to the room through the `BSP AI Helper` and projects the verse it hears. The helper installs once, runs hidden, and is controlled from the dock, so no second window needs to be open during a service.

## Highlights

- Engine, model and microphone chosen from the dock, with `Open Helper` when the window is needed
- Local engine with Moonshine Base bundled in the installer, so it works with no internet
- Cloud engine with Deepgram Nova 2 or Nova 3 for harder book names
- Cloud usage guard: auto-stop after silence and an optional session limit
- The helper starts and stops with OBS through a small Lua script, and stays in the menu bar or tray
- `Get the AI Helper` shortcut in the dock when the helper is not installed or not running

## Notes

- OBS cannot open a microphone for a browser dock, so this feature needs the helper installed
- Deepgram uses your own API key and your credits while it runs; the local engine costs nothing
- Test everything in your own environment before a live service


# Bible Song Pro - Version 2.0.0

## Release Summary

Bible Song Pro `Version 2.0.0` is the first major packaged release of the project.

Built on top of the original OBS custom dock workflow, this update expands Bible Song Pro into a broader release with desktop packaging, vMix support, translation tools, feedback reporting, and stronger sync reliability for live presentation use.

## Highlights

- Desktop builds for macOS, Windows, and Linux
- vMix integration with configurable connection and output controls
- In-app feedback reporting to GitHub through the bundled backend
- Song translation workflow with provider configuration and testing
- Pinned and recent Bible reference tools in the workspace
- Improved OBS display sync reliability
- Refactored and modularized runtime for easier maintenance and future updates

## Included Download

Release assets may include:

- OBS package with `Bible Song Pro panel.html` and `BSP_display.html`
- macOS desktop build
- Windows installer and portable build
- Linux build

## Notes

- OBS remains the main public workflow for this release
- vMix support is included in this release
- Standalone output work is still in progress and is not part of the public release messaging
- Test your workflow in your target environment before live use
