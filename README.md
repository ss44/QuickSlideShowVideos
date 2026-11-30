# QuickSlideShowVideos

A fast, **100% In Browser Slide Show Maker** built with Vue 3, TypeScript, Canvas 2D, and WebCodecs. Drop in hundreds of photos, pick transitions and smart effects, add music, preview live, and export an **MP4** or **WebM** locally—no server or uploads required.

![QuickSlideShow Editor](docs/screenshots/editor-studio.png)

## Features

- **Bulk Photo Drop & Reorder** — Drag in dozens or hundreds of photos (or a whole folder), reorder via drag-and-drop, expand to a grid, rotate, or sort (Name, Date, Reverse, Random).
- **Live WYSIWYG Preview** — Real-time playback with timeline scrubber, audio sync, and live duration & file-size estimates.
- **11 Transitions** — Crossfade, Cut, Slide (Left/Right/Up), Push, Zoom In/Out, Blur Dissolve, Dip to Black, and Wipe (Cycle or Random order).
- **Smart Effects** — **Blur Fill** backdrop for portrait/mixed-orientation photos, **Ken Burns** auto pan & zoom, **Beat Sync** (Web Audio beat detection), Color Looks, and Vignette.
- **Music Support** — Upload MP3/WAV/M4A/OGG or load a CORS-enabled direct audio URL with Loop, Fade In/Out, Start Offset, Volume, and **Match Music Length**.
- **Client-Side MP4 & WebM Export** — Hardware-accelerated WebCodecs encoding (`1080p`, `720p`, `4K`, `9:16 Vertical`, `1:1 Square`, `4:5 Portrait` at `30` or `60 fps`).
- **Prepare export while idle** lets a background worker start the next export while the editor is idle. Preparation pauses during playback or interaction. Turn it off to release the cached video.

| Smart Framing (Blur Fill) & Music | Local MP4 Export |
| :---: | :---: |
| ![Smart Framing and Music](docs/screenshots/smart-framing-music.png) | ![Export Ready](docs/screenshots/export-ready.png) |

## Editing and recovery

- Open **This photo** to frame a photo, add a caption, or set its duration. A fixed hold survives beat snapping. Match Music Length reserves fixed holds and distributes the remaining time, with a minimum of 0.4 seconds per flexible slide.
- Open **Arrange** to move the selected slide to a numbered position, add an opening or closing title, or sort photos. Date taken reads capture metadata locally and falls back to file modification time. Photo ZIPs contain the source photos in sequence. Captions and titles appear in video exports.
- Use **Undo** and **Redo** or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z for slide edits. Local drafts also recover photo order, text, music, and project settings after reload. Select **Resume draft** to continue, or save a named project.
- The editor checks video and soundtrack encoding support for the chosen output settings. When soundtrack encoding is unavailable, select a supported format or explicitly export without music.

For a repeatable large-album check, open `/bench/editor-benchmark.html` on the development server in a fresh browser profile. It imports 500 synthetic 2048 × 1536 JPEG files and measures first preview, scrub and grid interaction latency, and mounted cards.

## Quick Start

Requires **Node.js 20+** and a modern browser with WebCodecs (Chrome, Edge, Safari 16.4+, Firefox 130+).

```bash
npm install
npm run dev
```

## Production Build

Builds a static bundle into `dist/` that can be served from any static host:

```bash
npm run build
npm run preview
```

## Architecture & Agent Docs

Design decisions and subsystem guides live in [`.agents/`](.agents/README.md) ([ADR log](.agents/DECISIONS.md)).
