# SoundBoard

A small, quiet soundboard for Windows and Ubuntu.

- **Add sound** – pick one or more MP3s (WAV, OGG, M4A and FLAC work too). Each becomes a button.
- **Click** a button to play it, click again to stop. **Esc** or **Stop all** stops everything.
- **Hotkey** – hover a button and press the keyboard icon, then press a combination (e.g. `Ctrl + Alt + 1`, `F8`).
  On Windows hotkeys work even when SoundBoard is in the background (on Ubuntu, see Notes).
- Hover a button to **rename**, **replace the MP3** or **remove** it. Drag buttons to reorder.

Your board is saved automatically. SoundBoard keeps its own copy of each sound, so moving or deleting the
original file does not break a button.

## Run from source

```bash
npm install
npm start
```

## Build installers

```bash
npm run dist:linux   # dist/SoundBoard-*.AppImage and .deb
npm run dist:win     # dist/SoundBoard Setup *.exe and a portable .exe (run on Windows)
```

Or push a tag like `v1.0.0` (or run the **Build** workflow by hand) and GitHub Actions builds both;
the files appear under the run's *Artifacts*.

## Notes

- **Ubuntu (Wayland):** Electron cannot register global hotkeys on Wayland, so SoundBoard runs through
  XWayland. Hotkeys always work while SoundBoard is in front; whether they fire while another app is in
  front depends on the desktop. A hotkey shown in red could not be registered globally and only works in-app.
- A bare letter cannot be a hotkey (it would hijack typing everywhere): use Ctrl, Alt or Shift with a key,
  or a function key.
- Board location: `%APPDATA%\SoundBoard` on Windows, `~/.config/SoundBoard` on Ubuntu.
  Set `SOUNDBOARD_DATA` to keep it somewhere else.
