# InstaLandscape

A lightweight Windows desktop Instagram viewer (powered by Microsoft Edge WebView2) with a built-in **Landscape Video Rotation & Theater Mode** feature for watching sideways "tilt your phone" Reels and videos comfortably on desktop.

## Run

Double-click the standalone executable (no installer or extra DLLs needed):

- `target\release\insta_landscape.exe`

Your Instagram login session and cookies are saved automatically in `%LOCALAPPDATA%\InstaLandscape\WebView2`.

## Built-in Landscape Features

Whenever a Reel or video is on screen, a floating pill appears near the top of the video:

- **Rotate -90° / +90° (`Q` / `E` / `R`)**: Rotates sideways vertical videos into proper **16:9 widescreen landscape** without clipping inside Instagram's narrow vertical Reel column.
- **Theater / Expand (`T`)**: Expands the video into a centered cinema view.
- **Fullscreen (`F`)**: Toggles borderless window fullscreen.
- **Always on Top (`P`)**: Pins the window above other apps like a mini landscape player.
- **Cinema Playback Bar** (shown when rotated or in Theater mode):
  - Play / Pause (`Space`)
  - Clickable seek / scrub bar (`←` / `→` for ±5s)
  - Mute & Volume slider
  - Fit / Fill crop toggle
  - Playback speed (`0.75x` – `2x`)
  - Keep Rotation pin (keeps your rotation angle active when scrolling to the next Reel)
- **Reset (`0` or `Esc`)**: Returns immediately to normal Instagram view.

## Rebuild from Source

```powershell
cargo build --release --offline
```
