# Halftone Studio

Halftone Studio is a browser-based audio studio for recording takes, arranging tracks, and mastering a song. It runs fully in the browser with the Web Audio API. All songs, audio, and settings stay on your device in IndexedDB. Nothing is sent to a server.

The app is an installable Progressive Web App (PWA). After the first visit, it works offline. It is also available as a cross-platform desktop app for Windows, macOS, and Linux, built with Electron.

## Features

- **Song library** — Create, open, import, and delete songs. Each song is saved on its own in the library. Import a song ZIP exported from Halftone Studio to add its tracks, notes and lyrics, and version history back to the library.
- **Multitrack recording** — Arm a track, pick an input device, monitor through headphones, and record takes. A metronome and a loop region help you stay in time. The metronome on/off state is saved with each song.
- **Audio import** — Add WAV, MP3, M4A, OGG, or FLAC files to a track.
- **Arrangement** — Move, trim, split, duplicate, and delete clips on a timeline. Drag a track handle to reorder tracks. Set track volume, pan, mute, and solo. Undo and redo edits with keyboard shortcuts or the toolbar buttons.
- **Notes and lyrics** — Open Notes to write lyrics, chord ideas, or session notes. Notes save with the song and in its versions.
- **Song key and tempo** — Set a song key to transpose audio clips. Set a tempo that keeps drum clips on the beat.
- **Drum machine** — Build beats with a step grid. Choose from 12 drum kits, set bars, time signature, and patterns (A, B, C, ...). Add fills and humanize the timing. Joined beats stay joined with no gap when you change tempo or time signature, split a beat, or trim its end. Moved and pasted beats snap to the step grid.
- **Track effects** — Add built-in effects to any track: EQ, compressor, distortion, overdrive, fuzz, delay, reverb, and amp. Bypass or remove each effect, and set its controls. Effects play live, render into exports, and save with the song. The armed track's effects also process live input while you monitor, before any clips exist. Recorded takes stay dry and play back through the chain.
- **Mastering chain** — Shape the mix with a full master EQ (low cut, low shelf, three sweepable mid bands, high shelf, high cut), warmth (saturation), glue (compression), output gain, and a peak ceiling. Use presets (Streaming, Warm tape, Club, Vinyl cut, Clean) or set the controls by hand. Open Full EQ in the Master dialog for all tone controls.
- **Loudness metering and auto master** — See integrated loudness (LUFS), peak level, and loudness before the master. Choose a target (−14, −11, or −9 LUFS) and let Auto master match it.
- **Export** — Export the mastered mix as a 16-bit or 24-bit WAV at 44.1 or 48 kHz. Export one track as a WAV, or export the whole song as a ZIP: 24-bit WAV stems, a project file with track and clip settings, notes and lyrics, and the saved version history.
- **Version history** — Each save creates a version. Add an optional comment when you save. Open History to see each version with its comment and restore an earlier version.
- **Changelog** — See what changed in each version on the `/changelog` page. Open it from the **See what changed** link on the About page.
- **Install and offline use** — Install the app from a supported browser, or use the desktop app for Windows, macOS, and Linux. Download desktop installers from the `/download` page, which picks the build for your operating system. Use it without a network connection.

## Tech stack

- [React 19](https://react.dev/) and [TypeScript](https://www.typescriptlang.org/)
- [Vite 8](https://vite.dev/) for development and builds
- [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) and Workbox for the service worker and web app manifest
- Web Audio API (`AudioContext`, `OfflineAudioContext`, `AudioWorklet`) for recording, playback, processing, and rendering
- IndexedDB for local storage of songs, audio, plug-ins, versions, and settings
- `lucide-react` for icons, `sharp` for icon generation
- [Electron 45](https://www.electronjs.org/) and [electron-builder](https://www.electron.build/) for the desktop app

There is no backend and no database server.

## Requirements

- [Node.js](https://nodejs.org/) **20.19 or newer** (or 22.12 or newer). Vite 8 requires this.
- npm (included with Node.js)
- A modern desktop browser based on Chromium or Firefox, or Safari on macOS/iOS. For recording, the browser must support `getUserMedia` and `AudioWorklet`.
- A microphone, if you want to record takes.

The app uses HTTPS or `localhost` for microphone access. Browsers block microphone access on plain HTTP addresses that are not `localhost`.

## Getting started

1. Install the dependencies from the lockfile:

   ```bash
   npm ci
   ```

2. Start the development server:

   ```bash
   npm run dev
   ```

3. Open the URL that Vite prints. By default it is:

   ```
   http://localhost:3000
   ```

   The dev server listens on all network interfaces (`0.0.0.0`) on port `3000`.

### Build and preview the production version

```bash
npm run build
npm run preview
```

`npm run build` runs the TypeScript type check, then builds the app into `dist/`.
`npm run preview` serves `dist/` on port `3000`.

To make the service worker work during a preview on a remote host, set `PREVIEW_HOST` to that host name:

```bash
PREVIEW_HOST=my-preview.example.com npm run preview
```

### Run the desktop app

The desktop version wraps the same app in an Electron window for Windows, macOS, and Linux.

```bash
npm run desktop
```

This builds the app for Electron and opens the desktop window. The first run downloads the Electron binary for your platform. For live reload while you edit the code, run:

```bash
npm run desktop:dev
```

To make an unpacked desktop build for the current operating system:

```bash
npm run desktop:pack
```

To make an installer for the current operating system:

```bash
npm run desktop:dist
```

`desktop:dist` writes the output to `release/`. Run it on each operating system you want to ship to: it makes an NSIS installer for Windows, a DMG and ZIP for macOS, and an AppImage for Linux. The macOS build includes the microphone usage description for the system permission prompt. The macOS build is ad-hoc signed (`identity: "-"` in `electron-builder.yml`), so Apple silicon can run it, but it is not signed with an Apple Developer ID and not notarized. macOS warns you the first time you open it: open System Settings, go to Privacy & Security, and click **Open Anyway**. The Windows installer is not code-signed, so SmartScreen may warn you: click **More info**, then **Run anyway**.

A DMG can only be made on macOS. The `Build desktop installers` GitHub Actions workflow builds installers for Windows (`.exe`), macOS (Intel and Apple silicon `.dmg`), and Linux (`.AppImage`). The workflow ad-hoc signs the macOS app and verifies the signature. It uploads the installers as workflow artifacts. The workflow runs on every push to `main` (including merged branches), on pull requests that change the desktop files, and from the Actions tab. When you push a tag that starts with `v` (for example `v1.0.0`), the workflow also attaches the installers to a GitHub release.

The web app has a download page at `/download`. It detects the visitor's operating system and links to the installers. Open it from the **Download desktop app** link on the Library page.

The installers are attached to [GitHub Releases](https://github.com/pmccomb83/halftone-studio/releases). The download page links to the latest release assets at `https://github.com/pmccomb83/halftone-studio/releases/latest/download/<file-name>`. To publish a new version, push a tag that starts with `v` (for example `v1.0.0`). The `Build desktop installers` workflow builds the installers and attaches them to the release. On pushes to `main`, the workflow only uploads the installers as workflow artifacts.

## Available scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server on port 3000. |
| `npm run build` | Type-check with `tsc --noEmit`, then build to `dist/`. |
| `npm run preview` | Serve the production build from `dist/`. |
| `npm run typecheck` | Run the TypeScript type checker only. |
| `npm run icons` | Regenerate the app icons in `public/` and `build/` from the SVG design with `sharp`. |
| `npm run desktop` | Build the app for Electron and open the desktop window. |
| `npm run desktop:dev` | Start Vite and open the desktop window with live reload. |
| `npm run desktop:build` | Type-check and build the app for Electron into `dist/` without the service worker. |
| `npm run desktop:pack` | Build an unpacked desktop app for the current OS in `release/`. |
| `npm run desktop:dist` | Build a desktop installer for the current OS in `release/`. |

## How to use the app

1. **Start a song.** On the Library page, select **New song**. To edit a saved song, open it from the library list. Select **Import song** to add a song from a ZIP exported with **Export song**, or select **Audio folder** to import a folder of audio files. A ZIP import brings back the tracks, clips, notes and lyrics, master settings, and saved version history. The audio comes from the exported track stems. A folder import makes one track for each audio file in the folder. Each page has its own URL: the library is `/`, a new song is `/new`, each saved song is `/songs/<song-id>`, the desktop download page is `/download`, the changelog is `/changelog`, and the about page is `/about`. On the non-Studio pages, open the page menu in the header to move between the Library and About pages, or open GitHub. The Changelog link is on the About page. The browser Back and Forward buttons move between pages.
2. **Set up audio.** In the Studio, open the input and output setup. Choose your microphone and select **Enable input**. The browser asks for microphone permission the first time. Choose your output device if you want a specific speaker or headphones.
3. **Record a take.** Arm a track, then select Record on the transport bar. Select Stop to finish the take. The take is added to the armed track.
4. **Import audio.** Select **Add track**, then **Import**, to add an audio file. The import makes a new track for the file.
5. **Arrange.** Drag clips on the timeline to move them, or drag them onto another track. Drag clip edges to trim. Use the clip inspector to split, duplicate, set gain, or delete a clip. Drag the grip on a track header to reorder tracks. Focus the grip and use the Up or Down arrow keys to move a track by keyboard.
6. **Add drums.** Select **Add drum track**, then open the drum editor. Place hits on the step grid, choose a kit, and set the tempo. Select Apply to render the beat into a clip.
7. **Add effects.** Open the track menu and select **Effects**. Add an effect (EQ, Compressor, Distortion, Overdrive, Fuzz, Delay, Reverb, or Amp), then set its knobs. Use the power button to bypass an effect or **X** to remove it. Arm the track and turn on monitoring to hear the chain on your live input. You can add, bypass, or remove effects while the song plays or records. The effect chain switches with a short crossfade, so backing playback and live input monitoring do not stop or click.
8. **Master.** Use the Master panel to pick a preset, turn the knobs, and set a loudness target and ceiling. Select **Auto master** to match the target loudness.
9. **Save.** Select **Save**, or press `Ctrl+S` (`Cmd+S` on macOS). Each save asks for an optional comment, then creates a new version. The comment shows with the version in History. The app does not save automatically. It warns you if you close the tab with unsaved changes.
10. **Export.** Select **Export master** for the final WAV. Select **Export song** for a ZIP of all track stems, the project file, notes and lyrics, and the saved version history.
11. **Install.** In a supported browser, select **Install app** to install it as a standalone app for offline use.

### Keyboard shortcuts (Studio)

| Key | Action |
| --- | --- |
| `Space` | Play or pause. |
| `Home` | Reset the playhead to the beginning. |
| `Delete` or `Backspace` | Delete the selected clip. |
| `Ctrl+Z` / `Cmd+Z` | Undo the last edit. |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` or `Ctrl+Y` | Redo the last undone edit. |
| `Ctrl+S` / `Cmd+S` | Save the current song. |
| `Escape` | Close the open dialog or cancel a prompt. |

Knobs support keyboard input. Focus a knob and use the arrow keys to change its value. Double-click a knob to reset it to its default value.

## Audio and data

- Songs, audio clips, versions, and settings are stored in the IndexedDB database named `halftone-studio`. In the desktop app, the data stays in the app's user data folder (for example `~/.config/Halftone Studio` on Linux). Songs in the desktop app are separate from songs saved in a web browser.
- Saved audio is stored as mono floats.
- Only the settings (active song, audio devices, input gain, auto gain) and the last open song are restored on the next visit. Even so, save your work before you close the tab.
- To delete the stored data, delete songs in the Library or clear the site data in your browser.
- To reset the app fully, clear the site data for the app's address in your browser settings, or delete the app's user data folder in the desktop app.

## Desktop notes

- The desktop app serves the built files from a local `app://` address. Routing, IndexedDB, audio worklets, and microphone access work the same way as in a secure web page.
- The desktop app needs the microphone permission from the operating system. On macOS, the app includes the microphone usage description in its Info.plist.
- Exported WAV and ZIP files go to your Downloads folder.
- The app runs as a single window. Open it again to bring the existing window to the front.

## Browser notes

- Microphone access needs a secure context: `https://` or `http://localhost`.
- Output device selection uses `AudioContext.setSinkId`. Browsers that do not support it route audio to the system default output.
- Plug-ins must be Web Audio modules: a `.js` or `.mjs` file that registers one or more `AudioWorkletProcessor` classes.
- On iOS, recording works in Safari, subject to the iOS microphone permission prompt.

## Project structure

```
├── index.html
├── LICENSE
├── package.json
├── vite.config.ts             # Vite, React, PWA, and desktop build settings
├── electron-builder.yml       # Desktop installer settings for Windows, macOS, and Linux
├── tsconfig.json
├── build/
│   ├── icon.png               # Desktop app icon (generated)
│   ├── icon.ico               # Windows app icon (generated)
│   └── entitlements.mac.plist # macOS hardened runtime and microphone entitlement
├── electron/
│   └── main.cjs               # Electron main process: window, app:// protocol, permissions
├── public/
│   ├── capture-processor.js   # AudioWorklet processor for recording
│   ├── drums/samples.bin      # Bundled drum sample bank
│   ├── drums/ATTRIBUTION.txt  # Drum sample credits and licences
│   └── ...                    # Icons and PWA assets
├── scripts/
│   ├── generate-icons.mjs     # Creates PNG and ICO icons for the web and desktop apps
│   ├── desktop-dev.mjs        # Starts Vite and Electron together for development
│   └── build_drum_samples.py  # Dev helper that packs the drum sample bank
└── src/
    ├── main.tsx               # App entry point
    ├── App.tsx                # App state, save/load, recording and export flows
    ├── types.ts               # Shared types
    ├── styles.css             # App styles
    ├── audio/                 # Audio engine, drums, import, loudness, WAV, ZIP, peaks
    ├── components/            # UI components (arrangement, transport, drums, FX, ...)
    └── lib/                   # Presets, device mapping, IndexedDB storage, URL routes
```

## Development notes

- `scripts/generate-icons.mjs` writes `icon.svg`, the PWA icons, the Apple touch icon, and `favicon.ico` into `public/`, and writes the desktop icons `icon.png` and `icon.ico` into `build/`.
- `npm run build` makes the web/PWA build. `npm run desktop:build` makes the Electron build in `dist/` with `vite build --mode desktop`. The desktop build leaves out the service worker and web app manifest.
- `scripts/build_drum_samples.py` is a development helper. It needs local source sample packs in `/tmp/drumzips` and `ffmpeg`. You do not need it to run or build the app, because the packed sample bank is already in `public/drums/samples.bin` and `src/audio/drumSampleBank.ts`.

## Credits and licences

- **Drum samples:** The bundled drum samples come from free sample packs. Some are CC0 1.0 / Public Domain, and some are CC BY 4.0 and need credit. See [public/drums/ATTRIBUTION.txt](public/drums/ATTRIBUTION.txt) for the full list, sources, and licences.
- **Fonts:** DM Sans, Fraunces, and IBM Plex Mono are loaded through `@fontsource` packages. Each font keeps its own licence.

## Contributing

The `main` branch is protected. All changes must come through a pull request. Fork the repository or create a branch, make your changes, and open a pull request into `main`.

## Licence

Halftone Studio is open source and free to use under the [MIT License](LICENSE).
