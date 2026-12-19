# Bible Song Pro - Next Release (unreleased)

## Release Summary

These notes cover the next release. It brings the OBS dock and the display to parity with Bible Song Pro Studio, and adds **Live Scripture**: the dock listens to the room through a small helper app and projects the verse it hears.

The lower third is now the Studio's card, the display fits a verse to the frame without shrinking the lower third, and the reference box completes book names as you type. Live Scripture runs on your own computer with a bundled model, or through Deepgram with your own key.

## Highlights

**Studio parity**

- The lower third is the Studio's card: rounded, lifted off the bottom of the stage, its width and corners from your lower third settings, its height growing with the text, with the reference under the verse
- One background on the lower third — the colour or gradient in the chrome picker, or a picture or video behind it — instead of two stacked
- Auto-fit fits a full-screen verse to the frame in both directions, and never shrinks the lower third, which keeps the size you chose
- The version reads inside the reference; the version bar card under it is off until you turn it on in the theme studio
- Book-name completion in the reference box: a ghost preview as you type, a picker for the numbered books, and ranges like `Ps 23-24` normalised to `Ps 23:1` on Enter
- The chrome media controls (Lines, FS/LT, BG/GB, colour, background type) stay on every tab and share one state with the theme studio

**Live Scripture**

- Engine, model and microphone chosen from the dock, with `Open Helper` when the window is needed
- Local engine with Moonshine Base bundled in the installer, so it works with no internet
- Cloud engine with Deepgram Nova 2 or Nova 3 for harder book names
- Cloud usage guard: auto-stop after silence and an optional session limit
- The helper starts and stops with OBS through a small Lua script, and stays in the menu bar or tray
- `Get the AI Helper` shortcut in the dock when the helper is not installed or not running

**Release pipeline**

- One workflow builds the app for macOS (arm64 and Intel), Windows and Linux, the OBS Core zip, and the helper, and attaches them to a draft release for you to check

## Notes

- OBS cannot open a microphone for a browser dock, so Live Scripture needs the helper installed; every other feature works without it
- Deepgram uses your own API key and your credits while it runs; the local engine costs nothing
- The macOS builds are unsigned, so macOS asks you to right-click the app and choose Open the first time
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
