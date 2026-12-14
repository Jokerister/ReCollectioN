> [!NOTE]
> **Thank you to [Kumiko7](https://github.com/Kumiko7), creator of [rezelos-port](https://github.com/Kumiko7/rezelos-port), for reconstructing and preserving *Re:Zero − Starting Life in Another World: Lost in Memories*.** ReCollectioN builds directly on that work—this edition would not exist without it.

# Re:Zero Lost in Memories — ReCollectioN

A fan-made Windows desktop edition of the offline story viewer featuring complete English and Russian localization alongside the original Japanese, a redesigned launch experience, and visual novel quality-of-life enhancements.

---

## Features

### Complete Localization (Japanese · English · Russian)
- **Full Story Coverage:** All **724 playable sections** translated into English and Russian (all 268 main-story sections plus all 456 side-story, event, quest, tutorial, and transcendent sections), with live switching between `JP`, `EN`, and `RU` at any time. The translations were produced with AI assistance and are still being reviewed for accuracy and character voice.
- **Complete Interface & Metadata:** Localized menus, character names, gallery cards and voice captions, unlock conditions, lock keys, and story video subtitles.
- **20 Unreleased Gallery Cards:** Full support for the 20 unreleased official gallery illustrations introduced in Kumiko7 `rezelos-port` v1.2 with localized tab, badges, and card titles.
- **Proportional Cyrillic & Latin Typography:** Custom `LatinCyr` bitmap font atlases, space-aware line wrapping, localized choice auto-sizing, hold-`J` Japanese text peek, and optional dual-language backlog.

### Desktop Launcher & Seamless Updates
- **Atmospheric Launch Experience:** Memory Corridor artwork with gentle looping title music (with a mute toggle that remembers your preference) and automatic Windows display language detection (`EN / RU / JA`).
- **One-Click Installation:** Automatically downloads the upstream [Kumiko7 v1.2 base archive](https://github.com/Kumiko7/rezelos-port/releases/tag/v1.2), verifies SHA-256 checksums, supports resumable downloads, or lets you point to an existing extracted game folder.
- **Automatic Add-On & Launcher Updates:** New localization releases and launcher improvements update directly inside the launch screen while keeping your base game and saves intact.

### Visual Novel & UI Enhancements
- **Redesigned Desktop Home Screen:** Fullscreen window support, readable autosave preview, Classic Main Menu toggle, expanded 1:1 stage mode with ambient dynamic backdrop, and readable Memory Points HUD.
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
> The v0.4.3 launcher is unsigned. Windows SmartScreen may report an unknown publisher. Download from this repository's Releases page and compare the ZIP with its `.zip.sha256` file to verify that it matches the published archive. You can also use the browser edition below with your Windows security settings in place.

### Browser edition

1. Install [Node.js](https://nodejs.org/) if needed.
2. Download [`ReCollectioN-0.4.4-browser.zip`](https://github.com/Jokerister/ReCollectioN/releases/download/v0.4.3/ReCollectioN-0.4.4-browser.zip) and extract the entire ZIP.
3. Extract the [Kumiko7 v1.2 base archive](https://github.com/Kumiko7/rezelos-port/releases/tag/v1.2), or use an existing extracted copy. Keep both `.7z` parts together and start extraction from `.001`.
4. Run `Play-in-browser.bat` and paste the path to the extracted game folder or its `viewer/public` folder. Keep the terminal window open while playing. If the browser does not open, visit `http://127.0.0.1:52954/`.

The browser edition includes the viewer and translation. Download new browser ZIPs manually when updates are available. Saves are stored in your browser profile. Use the same profile next time, or move saves between editions with the in-game export and import controls.

---

## Controls & Shortcuts

| Key / Input | Action |
| :--- | :--- |
| `Space` / Click | Advance dialogue |
| `Backspace` | Step back one line |
| `L` / Scroll Up | Open story backlog |
| `J` *(hold)* | Peek original Japanese text |
| `V` | Replay current voice line |
| `H` / Middle-Click | Hide / show UI |
| `F2` | Cycle language (`JP` / `EN` / `RU`) |
| `F5` / `F9` | Quick Save / Quick Load |
| `A` / `S` | Toggle Auto-Read / ×5 Speed |
| `F` | Toggle Fullscreen |

---

## Build from Source

Requires Windows x64, **.NET 8 SDK**, **Node.js + npm**, **Python 3.10+** (`tools/requirements.txt`), and **7-Zip**. Run in PowerShell from the repository root:

```powershell
python -m pip install -r tools/requirements.txt
.\Build-Release.ps1 -Version 0.4.3
```

The build writes the Windows and browser ZIPs and their `.sha256` files into `out/`. The Windows ZIP bundles the launcher, translated add-on, release catalog, third-party notices, and standalone `7za.exe` with its source archive. The browser ZIP bundles the viewer, translated add-on, and the two readable launch scripts. No copyrighted game media or raw game data is stored in this repository.

---

## Credits & Legal

- Upstream story viewer, Live2D/asset pipeline, and downloadable base package by **[Kumiko7](https://github.com/Kumiko7)** ([rezelos-port](https://github.com/Kumiko7/rezelos-port)).
- See [THIRD-PARTY.md](THIRD-PARTY.md) for bundled dependencies, font sources, and redistribution notices.
- *Re:Zero − Starting Life in Another World: Lost in Memories* and its assets belong to their respective rights holders. **ReCollectioN** is an unofficial, non-commercial fan project.
