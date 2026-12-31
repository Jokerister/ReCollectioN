> [!IMPORTANT]
> **No Copyrighted Content Is Hosted in This Repository.** This repository contains **only** original viewer code, launchers, tooling, and fan-made text localizations. It does **not** store, bundle, or distribute any copyrighted game assets, media, audio, video, Live2D models, or proprietary game data from *Re:Zero − Starting Life in Another World: Lost in Memories*. ReCollectioN operates solely using **user-provided local game files** supplied on the user's own device.

# Re:Zero Lost in Memories — ReCollectioN

A fan-made **Windows desktop**, **Android**, **macOS**, and **Linux / Steam Deck** edition of the offline story viewer featuring complete English, Russian, Spanish (LatAm), French, Brazilian Portuguese, and Vietnamese localization alongside the original Japanese, redesigned launchers, and visual novel quality-of-life enhancements.

Download the latest build for your platform from the **[Download Page](https://jokerister.github.io/ReCollectioN/)** or **[GitHub Releases](https://github.com/Jokerister/ReCollectioN/releases)**.

> [!NOTE]
> **Thank you to [Kumiko7](https://github.com/Kumiko7), creator of [rezelos-port](https://github.com/Kumiko7/rezelos-port), for reconstructing and preserving *Re:Zero − Starting Life in Another World: Lost in Memories*.** ReCollectioN builds directly on that work—this edition would not exist without it.

---

## What’s new in v0.7.2

- **Lettering, font & word-wrap fixes:** Fixed full-width curly quote spacing (`‘’“”`) on `SEGA_MatisseN_v2-B`, added missing `☰`/`↶` and symbol glyph fallbacks across base Japanese fonts, and fixed French narrow no-break space (`\u202f`) preservation & non-breaking word wrapping in `unityui.js`.
- **6-language localization QA polish:** Realigned **50 shifted Spanish gallery card titles** in `es/data.json`, removed a stray JS comment key for exact 6-language `data.json` parity (`6,472` strings), fixed **75** French `Effacer` → `Terminer` unlock conditions and English leaks, cleaned Portuguese/Russian/Spanish/English/Vietnamese typos and unbalanced quotes, and normalized 194 full-width parentheses.
- **Unified `v0.7.2` versioning:** Windows, Android (`versionCode 29`), macOS, Linux / Steam Deck, and Browser releases now all share `0.7.2`.
- **Home screen dialogue box fix (from `v0.7.1`):** Fixed the Modern Home menu covering the character speech balloon, centered the balloon cleanly across `std`/`wide`, moved the narrow Android `9:16` Modern Home balloon to the clear lower-center area, clamped narrow Classic Home inside the stage edge, and raised balloon z-order above menu chrome.
- **Game base `v1.3.0` support:** Upgraded support to Kumiko7 `rezelos-port` **v1.3.0** with ported CLUT reverse-lighting, black-fog prewarm, and Live2D `partDefaults` fixes, plus automatic launcher base upgrades and cleanup of superseded base folders.
- **Vietnamese (`VI`) localization (7 languages total):** Added a Vietnamese translation contributed by [lethanhson69420-alt](https://github.com/lethanhson69420-alt) (QA-reviewed, font-built, and UI-fitted for ReCollectioN) covering all **724 playable sections**, menus, gallery, and subtitles (translated directly from Japanese), rebuilt `LatinCyr` bitmap font atlases (`424` glyphs including Vietnamese diacritics and vector `♪`/`♫`), and responsive 7-language UI sizing across desktop and mobile.
- **In-launcher changelog:** Windows, Android, macOS, and Linux launchers now display an expandable `v0.7.2` changelog card in all 7 languages.

[Report a translation or viewer issue](https://github.com/Jokerister/ReCollectioN/issues) with the language, chapter, and a screenshot or line number.

## Features

### Complete Localization (7 languages — JP · EN · RU · ES · FR · PT · VI)
- **Full Story Coverage:** All **724 playable sections** translated into **English, Russian, Spanish (LatAm), French, Brazilian Portuguese, and Vietnamese** (all 268 main-story sections plus all 456 side-story, event, quest, tutorial, and transcendent sections), with live switching between `JP`, `EN`, `RU`, `ES`, `FR`, `PT`, and `VI` at any time. Fan translations are continuously refined for accuracy and character voice.
- **Complete Interface & Metadata:** Localized menus, character names, gallery cards and voice captions, unlock conditions, lock keys, story video subtitles, and desktop/mobile controls.
- **20 Unreleased Gallery Cards:** Full support for the 20 unreleased official gallery illustrations introduced in Kumiko7 `rezelos-port` v1.2 with localized tab, badges, and card titles.
- **Proportional Cyrillic & Latin Typography:** Custom `LatinCyr` bitmap font atlases, space-aware line wrapping, localized choice auto-sizing, hold-`J` Japanese text peek, and optional dual-language backlog.

### Desktop & Android Launchers
- **Atmospheric Launch Experience:** Memory Corridor artwork with gentle looping title music (with a mute toggle that remembers your preference) and automatic display language detection (`JA / EN / RU / ES / FR / PT / VI`), plus cross-platform notifications linking the Windows and Android builds.
- **Local Game Data & Verification:** Point the launcher to your local extracted game data folder, verify file integrity, and keep your game files and saves intact across updates.
- **Automatic Add-On & Launcher Updates:** New localization releases and Windows launcher improvements update directly inside the launch screen while keeping your game files and saves intact.
- **Android Foreground Service & Collapsible Tools:** Android setup and add-on updates run in a foreground service with notification progress and **Cancel** support; secondary utilities (**Storage**, **Open in browser**, **Choose game folder**, and **Diagnostics**) stay neatly tucked under **More ▾**.

### Visual Novel & UI Enhancements
- **Redesigned Home Screen & Interactive Character Positioning:** Fullscreen window support, readable autosave preview, Classic Main Menu toggle, expanded 1:1 stage mode with ambient dynamic backdrop, and readable Memory Points HUD. In **Hide UI** mode on the Home screen, you can freely drag and zoom (`0.2×–4.5×`) Live2D characters (`Right-drag` + `Wheel` + `R` reset on PC; 1-finger drag + 2-finger pinch on Android) and save custom positions per character.
- **Android Mobile Experience:** Adaptive `9:16` portrait fill on tall phone screens (automatically switching to `3:4` in landscape), immersive fullscreen + notch safe areas, selectable **Render Quality** (`0.75×`, `1×`, or up to `2×`), LRU Live2D memory management, WakeLock during Auto mode/video playback, automatic background/lock-screen audio pause and resume, responsive Gallery with swipe navigation, and portable JSON save backup via Android's document picker.
- **Reader Controls & Saves:** Voice replay (`V`), auto-read voice sync, hide-UI screenshot mode (`H` or middle-click), quick save/load (`F5` / `F9`), portable JSON save export/import, and a built-in Soundtrack player in the Gallery.

---

## Quick Start (Windows)

### Desktop launcher

1. Download the latest `ReCollectioN-*-win-x64.zip` archive from **[Releases](https://github.com/Jokerister/ReCollectioN/releases)**.
2. Extract the entire archive to a writable folder and run **`ReCollectioN.exe`** *(requires Windows x64 and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/))*.
3. On the launch screen, click **Choose game folder** to select your local extracted game data folder (`viewer/public`), then click **Install** to apply the ReCollectioN localization add-on.
4. Click **Play** once setup finishes. After installation, the game runs completely offline.

> [!TIP]
> Your installed game, settings, and save profile live in the `Local/` folder next to `ReCollectioN.exe`. Keep `Local/` with the executable if you move the folder.

> [!NOTE]
> The v0.7.2 Windows launcher is unsigned. Windows SmartScreen may report an unknown publisher. Download from this repository's Releases page and compare the ZIP with its `.zip.sha256` file to verify that it matches the published archive. You can also use the cross-platform browser edition below with your security settings in place.

### Cross-Platform Browser Edition (Windows)

1. Install [Node.js](https://nodejs.org/) if needed.
2. Download [`ReCollectioN-0.7.2-macOS-Linux-Browser.zip`](https://github.com/Jokerister/ReCollectioN/releases/download/v0.7.2/ReCollectioN-0.7.2-macOS-Linux-Browser.zip) and extract the entire ZIP.
3. Run `Play-in-browser.bat`. On first launch, enter the path to your local extracted game data folder (`viewer/public`). The path is remembered automatically for future launches.
4. Keep the terminal window open while playing.

The cross-platform bundle includes the viewer and translation. Saves are stored in your browser profile; use **Settings → Story → Export Save / Import Save** to move progress between editions.

---

## Quick Start (macOS, Linux & Steam Deck)

> [!TIP]
> Running on Mac, Linux, or Steam Deck requires a Chromium-based browser (**Google Chrome**, **Chromium**, **Brave**, **Edge**) or **Firefox** for full `.ogg` audio and `.webm` video support *(Safari on macOS lacks Ogg audio support)*.

### Native Launcher (Recommended — No Node.js Required)

- **macOS (Apple Silicon & Intel):** Download **`ReCollectioN-macos-universal.dmg`** from the **[Download Page](https://jokerister.github.io/ReCollectioN/)** or **[Releases](https://github.com/Jokerister/ReCollectioN/releases)**, drag **ReCollectioN.app** to Applications *(on first launch, **Right-click → Open** or allow in **System Settings → Privacy & Security**)*, choose your local `viewer/public` folder, and click **Install → Play**.
- **Linux & Steam Deck:** Download **`ReCollectioN-linux-x64.AppImage`** from the **[Download Page](https://jokerister.github.io/ReCollectioN/)** or **[Releases](https://github.com/Jokerister/ReCollectioN/releases)**, mark it executable (`chmod +x ReCollectioN-linux-x64.AppImage`), run it, choose your local `viewer/public` folder, and click **Install → Play**. Can be added directly to Steam as a Non-Steam Game in Gaming Mode.

### Cross-Platform Browser Edition (macOS — Node.js)

1. Install [Node.js](https://nodejs.org/) *(or `brew install node`)* and **Google Chrome** or **Firefox**.
2. Download [`ReCollectioN-0.7.2-macOS-Linux-Browser.zip`](https://github.com/Jokerister/ReCollectioN/releases/download/v0.7.2/ReCollectioN-0.7.2-macOS-Linux-Browser.zip) and extract it to any folder.
3. Double-click **`Play-on-macOS.command`**.
   - *macOS 12–14*: if blocked on first launch, **Right-click → Open** once.
   - *macOS 15 Sequoia+*: click **Done** on the warning, open **System Settings → Privacy & Security → Open Anyway**, or run `xattr -d com.apple.quarantine Play-on-macOS.command` once in Terminal.
4. On first launch, enter the path to your local extracted `viewer/public` folder. The launcher automatically opens Chrome/Firefox and remembers your game data path for all future runs.

### Cross-Platform Browser Edition (Linux & Steam Deck — Node.js)

1. Install **Node.js** and a browser (`google-chrome`, `chromium`, `brave`, `microsoft-edge`, or `firefox`; Flatpak browsers are auto-detected too).
2. Download and extract [`ReCollectioN-0.7.2-macOS-Linux-Browser.zip`](https://github.com/Jokerister/ReCollectioN/releases/download/v0.7.2/ReCollectioN-0.7.2-macOS-Linux-Browser.zip).
3. Run **`./Play-on-Linux-SteamDeck.sh`** from a terminal *(or pass `--base /path/to/viewer/public`)* and provide the path to your local extracted `viewer/public` folder on first run.
4. **Steam Deck Gaming Mode:** Add `Play-on-Linux-SteamDeck.sh` to Steam as a Non-Steam Game *(from Desktop Mode → Steam → Add a Non-Steam Game)*. When launched from Gaming Mode, it automatically opens a fullscreen Chromium `--app` window (close or exit cleanly via Steam's Stop/Exit button).

---

## Quick Start (Android)

1. Download **`ReCollectioN-Android-0.7.2.apk`** from **[Releases](https://github.com/Jokerister/ReCollectioN/releases)** *(requires **Android 8.0+** and an up-to-date **Android System WebView**; optionally verify the APK against `.apk.sha256`)*.
2. Install the APK on your device. Installing a newer APK over an older ReCollectioN release keeps your installed game files and saves intact *(keep the same signing key across upgrades)*.
3. Open **ReCollectioN**, import your local `viewer/public` folder via **More ▾ → Choose game folder**, and tap **Install** to apply the localization add-on. Setup runs in a foreground notification service with **Cancel** support.
4. Tap **Play** once setup finishes — the game runs completely offline in Android WebView.
5. Tap **More ▾** in the launcher whenever you need extra tools:
   - **Storage:** inspect disk usage, clear leftover temporary files, or reinstall viewer/add-on files while keeping saves/settings.
   - **Open in browser:** host the local game server on your phone and play in an external mobile browser if preferred.
   - **Choose game folder:** import or switch your local extracted `viewer/public` folder on your phone.
   - **Diagnostics:** view Android/WebView details, RAM/storage info, and rendering logs.
6. Use **Settings → Story → Export Save / Import Save** inside the game to transfer save backups between Windows, Browser, and Android.

See [android/README.md](android/README.md) for additional Android details and build instructions.

---

## Controls & Shortcuts

### Desktop (Windows & Browser)

| Key / Input | Action |
| :--- | :--- |
| `Space` / Click | Advance dialogue |
| `Backspace` | Step back one line |
| `L` / Scroll Up | Open story backlog |
| `J` *(hold)* | Peek original Japanese text |
| `V` | Replay current voice line |
| `H` / Middle-Click | Hide / show UI |
| `Right-drag` / `Wheel` / `R` *(Home Hide UI)* | Move, zoom (`0.2×–4.5×`), or reset character position |
| `F2` | Cycle language (`JP` / `EN` / `RU` / `ES` / `FR` / `PT` / `VI`) |
| `F5` / `F9` | Quick Save / Quick Load |
| `A` / `S` | Toggle Auto-Read / ×5 Speed |
| `F` | Toggle Fullscreen |

### Touch Controls (Android)

| Gesture / Key | Action |
| :--- | :--- |
| **Tap** | Advance dialogue |
| **Swipe up** *(in story)* | Open story backlog |
| **Swipe down** *(in story)* | Hide / show story UI |
| **1-finger drag / 2-finger pinch** *(Home Hide UI)* | Move and zoom (`0.2×–4.5×`) Home character |
| **Swipe left / right** *(in Gallery)* | Previous / next illustration |
| **Android Back** | Toggle in-game menu, close dialogs, or return to launcher |

---

## Build from Source

### Windows & Browser

Requires Windows x64, **.NET 8 SDK**, **Node.js + npm**, **Python 3.10+** (`tools/requirements.txt`), and **7-Zip**. Run in PowerShell from the repository root:

```powershell
python -m pip install -r tools/requirements.txt
.\Build-Release.ps1 -Version 0.7.2
```

The build writes the Windows and browser ZIPs and their `.sha256` files into `out/`. The Windows ZIP bundles the launcher, translated add-on, release catalog, third-party notices, and standalone `7za.exe` with its source archive. The browser ZIP bundles the viewer, translated add-on, and the two readable launch scripts. No copyrighted game media or raw game data is stored in this repository.

### Android APK

Requires **JDK 11+**, **Android SDK Platform & Build Tools 31**, and **Node.js + npm** *(see [android/README.md](android/README.md) for signing options)*:

```powershell
.\android\Build-Debug.ps1 -ViewerVersion 0.7.2
```

Outputs `out\ReCollectioN-Android-<version>.apk` and its `.sha256` checksum.

---

## Credits & Legal

- Upstream story viewer and Live2D/asset pipeline by **[Kumiko7](https://github.com/Kumiko7)** ([rezelos-port](https://github.com/Kumiko7/rezelos-port)).
- English anime clip subtitle references & optional HD video pack by **[fpqc](https://github.com/fpqc/rezero-lim-en)** (CC0-1.0).
- Vietnamese localization contributed by **[lethanhson69420-alt](https://github.com/lethanhson69420-alt)**, with QA review, Vietnamese bitmap font atlas builds, UI layout sizing, and integration work done for ReCollectioN.
- See [THIRD-PARTY.md](THIRD-PARTY.md) for bundled dependencies, font sources, and redistribution notices.
- *Re:Zero − Starting Life in Another World: Lost in Memories* and its assets belong to their respective rights holders. **ReCollectioN** is an unofficial, non-commercial fan project; no copyrighted game assets are included in this repository, and the viewer runs exclusively using local game data supplied by the user.
