<p align="center"><img src="icons/icon128.png" width="96" alt="CineLens icon"></p>

# CineLens

Sharpen online video in one click and add cinematic colour looks, vignette and film grain, on any website.

CineLens applies a live filter to the videos you watch in your browser. Nothing is re-encoded or uploaded: the effect is drawn on top of the video, in the page, in real time.

![CineLens sharpens web video and adds cinematic colour](screenshots/01-overview.png)

![Before and after comparison line](screenshots/02-before-after.png)

| Crisper detail | Eight looks |
| --- | --- |
| ![Sharpening](screenshots/03-sharpen.png) | ![Eight colour looks](screenshots/04-looks.png) |

| Fine-tune everything | Works on any site |
| --- | --- |
| ![Adjustment sliders](screenshots/05-fine-tune.png) | ![Works on any site](screenshots/06-any-site.png) |

## Features

- **8 looks:** Original, Lucid, Cinematic, Warm Film, Vivid, Cool Moon, Vintage and Noir
- **Intensity slider** from 0 to 150%
- **Fine tuning:** sharpen, contrast, brightness, saturation, warmth, vignette and grain
- **Before / After line** you can drag across the video to compare
- **Lens button** on each video for quick access, which you can hide
- **`Alt+C`** toggles CineLens on any page
- Works on any site with HTML5 video, including videos inside frames
- Settings are remembered

## Install

**From source**

1. Download this repository (Code → Download ZIP) and unzip it.
2. Open `chrome://extensions` in Chrome, Edge, Brave or any Chromium browser.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the project folder.
5. Open a page with a video and click the CineLens icon.

CineLens has also been submitted to the Chrome Web Store.

## Privacy

- No network requests
- No analytics, no tracking, no data collection
- The only permission is `storage`, used to remember your own settings on your device
- It runs on all sites because videos can be anywhere, but it only touches `<video>` elements

## How it works

Each look is a set of parameters (sharpen, contrast, saturation, shadow and highlight tint, vignette, grain). `looks.js` turns those parameters into an SVG filter, and `content.js` applies that filter to the `<video>` elements on the page. The popup edits the same settings. There is no build step and there are no dependencies.

```
manifest.json   Manifest V3 definition
looks.js        Look definitions and filter maths (shared)
content.js      Applies the filter and draws the on-video panel
popup.html/css/js   Toolbar popup
background.js   Shows a one-time "NEW" badge after an update
icons/          Extension icons
screenshots/    Images used in this README
```

## Contributing

Bug reports, ideas, new looks and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## About

CineLens is a personal hobby project, vibe-coded with AI (Claude) as a way to learn how browser extensions and SVG filters work. It is free and open source.

## License

[MIT](LICENSE)
