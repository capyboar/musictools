# Capybara Lover

A free, no-ads music practice toolkit that runs in the browser and works
offline. It is a small installable Progressive Web App (PWA) with a retro
cyberpunk terminal look and a capybara on the homepage.

**Live site:** https://www.capybaralover.com/

## What's inside

- **Home** (`/`) – the capybara homepage and navigation.
- **Metronome** (`/metronome/`) – 30–300 BPM, type a BPM directly, tap the
  selected tone button repeatedly for tap tempo, four synthesized tones
  (WOOD, MECH, CRISP, SOFT), and the Italian tempo term with its English
  meaning for the current BPM.
- **Tuner** (`/tuner/`) – chromatic tuner using the microphone, with an
  adjustable A4 reference (410–480 Hz).
- **Grand Piano** (`/piano/`) – a playable piano keyboard using real grand
  piano samples (Salamander Grand Piano), with octave shift and sustain.

## Features

- Free, with no ads and no tracking.
- Works offline after the first visit, thanks to a service worker.
- Can be added to the home screen and used like an app.
- Client-side tab switching, so audio stays unlocked between pages on iOS.
- HTML and CSS with C compiled to WebAssembly; JavaScript only connects it to browser APIs. Prebuilt files are included, so no build step is needed to run the site.

## Run locally

The service worker and microphone need a secure context, so serve the files
over HTTP instead of opening them directly:

```bash
git clone https://github.com/capyboar/musictools.git
cd musictools
python3 -m http.server 8000
```

Then open http://localhost:8000/ in your browser.

## Build

With [Emscripten](https://emscripten.org/) activated, rebuild the files in the repository root:

```bash
sh src/build.sh
```

## Deploy

**Cloudflare Pages**

1. In the Cloudflare dashboard, go to **Workers & Pages → Create → Pages** and
   connect this repository (or upload the folder directly).
2. Framework preset: **None**. Build command: leave empty. Build output
   directory: `/` (the repository root).

**GitHub Pages**

1. In the repository, open **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**, select
   `main` and `/ (root)`, then save.

The app uses absolute paths such as `/metronome/`, so it expects to be served
from the root of a domain. For a project site under a subpath
(`https://<user>.github.io/<repo>/`), those paths would need to be adjusted.

## Project structure

```
.
├── index.html              # Homepage
├── metronome/index.html    # Metronome page
├── tuner/index.html        # Tuner page
├── piano/
│   ├── index.html          # Piano page
│   └── samples/*.mp3       # 29 grand piano samples
├── capy.js                 # WebAssembly loader and browser API bindings
├── capy.wasm               # Audio, page controllers and navigation
├── src/                    # C source and Emscripten build script
├── sw.js                   # Service worker (offline cache)
├── manifest.webmanifest    # PWA manifest
├── capybara.jpg            # Homepage photo
├── favicon.ico
├── apple-touch-icon.png
├── LICENSE
├── THIRD_PARTY_NOTICES.md
└── licenses/CC-BY-3.0.txt
```

## Credits and licenses

- Source code: [MIT License](LICENSE), Copyright (c) 2026 capyboar.
- Piano samples: **Salamander Grand Piano V3** by **Alexander Holm**,
  licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
  See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for full attribution.
