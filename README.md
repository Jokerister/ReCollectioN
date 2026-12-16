> [!NOTE]
> **Thank you to [Kumiko7](https://github.com/Kumiko7), creator of [rezelos-port](https://github.com/Kumiko7/rezelos-port), for reconstructing and preserving *Re:Zero − Starting Life in Another World: Lost in Memories*.** ReCollectioN builds directly on that work—this edition would not exist without it.

# Re:Zero Lost in Memories — ReCollectioN

A fan-made **Windows desktop**, **Android**, **macOS**, and **Linux / Steam Deck** edition of the offline story viewer featuring complete English and Russian localization alongside the original Japanese, redesigned launchers, and visual novel quality-of-life enhancements.

---

## Features

### Complete Localization (Japanese · English · Russian)
- **Full Story Coverage:** All **724 playable sections** translated into English and Russian (all 268 main-story sections plus all 456 side-story, event, quest, tutorial, and transcendent sections), with live switching between `JP`, `EN`, and `RU` at any time. The translations were produced with AI assistance and are still being reviewed for accuracy and character voice.
- **Complete Interface & Metadata:** Localized menus, character names, gallery cards and voice captions, unlock conditions, lock keys, story video subtitles, and desktop/mobile controls.
- **20 Unreleased Gallery Cards:** Full support for the 20 unreleased official gallery illustrations introduced in Kumiko7 `rezelos-port` v1.2 with localized tab, badges, and card titles.
- **Proportional Cyrillic & Latin Typography:** Custom `LatinCyr` bitmap font atlases, space-aware line wrapping, localized choice auto-sizing, hold-`J` Japanese text peek, and optional dual-language backlog.

### Desktop & Android Launchers
- **Atmospheric Launch Experience:** Memory Corridor artwork with gentle looping title music (with a mute toggle that remembers your preference) and automatic display language detection (`EN / RU / JA`), plus cross-platform notifications linking the Windows and Android builds.
- **One-Click Installation:** Automatically downloads the upstream [Kumiko7 v1.2 base archive](https://github.com/Kumiko7/rezelos-port/releases/tag/v1.2), verifies SHA-256 checksums, supports resumable downloads, or lets you point to an existing extracted game folder.
- **Automatic Add-On & Launcher Updates:** New localization releases and Windows launcher improvements update directly inside the launch screen while keeping your base game and saves intact.
- **Android Foreground Service & Collapsible Tools:** Android downloads and unpacking run in a foreground service with notification progress and **Cancel**/resume support; secondary utilities (**Storage**, **Open in browser**, **Choose game folder**, and **Diagnostics**) stay neatly tucked under **More ▾**.

### Visual Novel & UI Enhancements
- **Redesigned Home Screen & Interactive Character Positioning:** Fullscreen window support, readable autosave preview, Classic Main Menu toggle, expanded 1:1 stage mode with ambient dynamic backdrop, and readable Memory Points HUD. In **Hide UI** mode on the Home screen, you can freely drag and zoom (`0.2×–4.5×`) Live2D characters (`Right-drag` + `Wheel` + `R` reset on PC; 1-finger drag + 2-finger pinch on Android) and save custom positions per character.
- **Android Mobile Experience:** Adaptive `9:16` portrait fill on tall phone screens (automatically switching to `3:4` in landscape), immersive fullscreen + notch safe areas, selectable **Render Quality** (`0.75×`, `1×`, or up to `2×`), LRU Live2D memory management, WakeLock during Auto mode/video playback, automatic background/lock-screen audio pause and resume, responsive Gallery with swipe navigation, and portable JSON save backup via Android's document picker.
- **Reader Controls & Saves:** Voice replay (`V`), auto-read voice sync, hide-UI screenshot mode (`H` or middle-click), quick save/load (`F5` / `F9`), portable JSON save export/import, and a built-in Soundtrack player in the Gallery.

---

## Quick Start (Windows)

### Desktop launcher

1. Download the latest `ReCollectioN-*-win-x64.zip` archive from **[Releases](https://github.com/Jokerister/ReCollectioN/releases)**.
2. Extract the entire archive to a writable folder and run **`ReCollectioN.exe`** *(requires Windows x64 and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/))*.
3. On the launch screen, click **Install**. The launcher downloads the two parts of the [Kumiko7 v1.2 base archive](https://github.com/Kumiko7/rezelos-port/releases/tag/v1.2), verifies their SHA-256 hashes, and installs the localization add-on *(keep ~8 GB of free disk space for download and extraction)*. If you already have the base game extracted, click **Choose game folder** first.
4. Click **Play** once setup finishes. After installation, the game runs completely offline.

> [!TIP]
> Your installed game, settings, and save profile live in the `Local/` folder next to `ReCollectioN.exe`. Keep `Local/` with the executable if you move the folder.

> [!NOTE]
> The v0.4.15 Windows launcher is unsigned. Windows SmartScreen may report an unknown publisher. Download from this repository's Releases page and compare the ZIP with its `.zip.sha256` file to verify that it matches the published archive. You can also use the cross-platform browser edition below with your security settings in place.

### Cross-Platform Browser Edition (Windows)

1. Install [Node.js](https://nodejs.org/) if needed.
2. Download [`ReCollectioN-0.4.15-macOS-Linux-Browser.zip`](https://github.com/Jokerister/ReCollectioN/releases/download/v0.4.15/ReCollectioN-0.4.15-macOS-Linux-Browser.zip) and extract the entire ZIP.
3. Run `Play-in-browser.bat`. On first launch, either paste the path to an existing extracted [Kumiko7 v1.2 base](https://github.com/Kumiko7/rezelos-port/releases/tag/v1.2) (`viewer/public`) or press **Enter** to download and unpack it automatically *(requires 7-Zip on `PATH` for automatic download)*. The path is remembered automatically for future launches.
4. Keep the terminal window open while playing.

The cross-platform bundle includes the viewer and translation. Saves are stored in your browser profile; use **Settings → Story → Export Save / Import Save** to move progress between editions.

---

## Quick Start (macOS, Linux & Steam Deck)

> [!TIP]
> Running on Mac, Linux, or Steam Deck requires **Node.js** and a Chromium-based browser (**Google Chrome**, **Chromium**, **Brave**, **Edge**) or **Firefox** for full `.ogg` audio and `.webm` video support *(Safari on macOS lacks Ogg audio support)*. If you want the launcher to auto-download the base archive, also install **7-Zip** (`brew install sevenzip` on macOS, or `7zip`/`p7zip-full` on Linux).

### macOS (Apple Silicon & Intel)

1. Install [Node.js](https://nodejs.org/) *(or `brew install node`)* and **Google Chrome** or **Firefox**.
2. Download [`ReCollectioN-0.4.15-macOS-Linux-Browser.zip`](https://github.com/Jokerister/ReCollectioN/releases/download/v0.4.15/ReCollectioN-0.4.15-macOS-Linux-Browser.zip) and extract it to any folder.
3. Double-click **`Play-on-macOS.command`**.
   - *macOS 12–14*: if blocked on first launch, **Right-click → Open** once.
   - *macOS 15 Sequoia+*: click **Done** on the warning, open **System Settings → Privacy & Security → Open Anyway**, or run `xattr -d com.apple.quarantine Play-on-macOS.command` once in Terminal.
4. On first launch, paste the path to your extracted Kumiko7 v1.2 `viewer/public` folder, or press **Enter** to auto-download and extract it into `base/`. The launcher automatically opens Chrome/Firefox and remembers your base path for all future runs.

### Linux & Steam Deck

1. Install **Node.js** and a browser (`google-chrome`, `chromium`, `brave`, `microsoft-edge`, or `firefox`; Flatpak browsers are auto-detected too).
2. Download and extract [`ReCollectioN-0.4.15-macOS-Linux-Browser.zip`](https://github.com/Jokerister/ReCollectioN/releases/download/v0.4.15/ReCollectioN-0.4.15-macOS-Linux-Browser.zip).
3. Run **`./Play-on-Linux-SteamDeck.sh`** from a terminal *(or pass `--base /path/to/viewer/public`)*; on first run, paste your base folder path or press **Enter** to auto-download.
4. **Steam Deck Gaming Mode:** Add `Play-on-Linux-SteamDeck.sh` to Steam as a Non-Steam Game *(from Desktop Mode → Steam → Add a Non-Steam Game)*. When launched from Gaming Mode, it automatically opens a fullscreen Chromium `--app` window (close or exit cleanly via Steam's Stop/Exit button).

---

## Quick Start (Android)

1. Download **`ReCollectioN-Android-0.2.16.apk`** from **[Releases](https://github.com/Jokerister/ReCollectioN/releases)** *(requires **Android 8.0+** and an up-to-date **Android System WebView**; optionally verify the APK against `.apk.sha256`)*.
2. Install the APK on your device. Installing a newer APK over an older ReCollectioN release keeps your installed base game and saves intact *(keep the same signing key across upgrades)*.
3. Open **ReCollectioN** and tap **Install**. The launcher downloads the ~3.05 GB [Kumiko7 v1.2 base archive](https://github.com/Kumiko7/rezelos-port/releases/tag/v1.2), verifies SHA-256 hashes, unpacks the assets, and installs the add-on *(keep ~8 GB free storage for downloading and unpacking)*. Transfers run in a foreground notification service with **Cancel** and resume support.
4. Tap **Play** once setup finishes — the game runs completely offline in Android WebView.
5. Tap **More ▾** in the launcher whenever you need extra tools:
   - **Storage:** inspect disk usage, clear leftover download temp files, or reinstall game files while keeping saves/settings.
   - **Open in browser:** host the local game server on your phone and play in an external mobile browser if preferred.
   - **Choose game folder:** import an already extracted `viewer/public` folder on your phone to avoid redownloading the 3.05 GB base.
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
| `F2` | Cycle language (`JP` / `EN` / `RU`) |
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
.\Build-Release.ps1 -Version 0.4.15
```

The build writes the Windows and browser ZIPs and their `.sha256` files into `out/`. The Windows ZIP bundles the launcher, translated add-on, release catalog, third-party notices, and standalone `7za.exe` with its source archive. The browser ZIP bundles the viewer, translated add-on, and the two readable launch scripts. No copyrighted game media or raw game data is stored in this repository.

### Android APK

Requires **JDK 11+**, **Android SDK Platform & Build Tools 31**, and **Node.js + npm** *(see [android/README.md](android/README.md) for signing options)*:

```powershell
.\android\Build-Debug.ps1
```

Outputs `out\ReCollectioN-Android-<version>.apk` and its `.sha256` checksum.

---

## Credits & Legal

- Upstream story viewer, Live2D/asset pipeline, and downloadable base package by **[Kumiko7](https://github.com/Kumiko7)** ([rezelos-port](https://github.com/Kumiko7/rezelos-port)).
- See [THIRD-PARTY.md](THIRD-PARTY.md) for bundled dependencies, font sources, and redistribution notices.
- *Re:Zero − Starting Life in Another World: Lost in Memories* and its assets belong to their respective rights holders. **ReCollectioN** is an unofficial, non-commercial fan project.
