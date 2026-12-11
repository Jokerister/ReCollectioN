**Thank you to [Kumiko7](https://github.com/Kumiko7), creator of [rezelos-port](https://github.com/Kumiko7/rezelos-port), for reconstructing and preserving Re:Zero Lost in Memories. ReCollectioN builds on that work.**

# Re:Zero Lost in Memories — ReCollectioN

A fan-made Windows edition of the offline story viewer with new localization and a desktop launch experience.

## Highlights

- English and Russian translations for all 268 playable sections of the main story, with the Japanese original available at any time.
- A redesigned desktop home screen, a readable autosave preview, fullscreen play, and a Classic Main Menu option.
- Localized video subtitles, readable story stats, automatic text fitting for choices, and portable saves.
- One launch screen for installation, download progress, updates, and Play. Interrupted downloads can resume.
- The launch screen uses the Windows display language when it is English, Russian, or Japanese. You can select a different language on the launch screen.

## Play on Windows

1. Download **ReCollectioN-0.2.0-win-x64.zip** from [Releases](https://github.com/Jokerister/ReCollectioN/releases).
2. Extract the entire ZIP to a writable folder and run **ReCollectioN.exe**. Windows x64 and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) are required.
3. On the launch screen, choose **Install**. The launcher downloads the two parts of the [Kumiko7 v1.1 base archive](https://github.com/Kumiko7/rezelos-port/releases/tag/v1.1), checks their SHA-256 hashes, and installs the add-on. If the base game is already extracted, choose **Choose game folder** first. Allow about 8 GB of free space for the downloaded and extracted base.
4. Choose **Play** when installation completes. The installed game can run offline.

Your installation and save profile live in the Local folder next to the launcher. Keep that folder when moving the installation. The launcher uses a bundled release catalog, so friends can install from a shared ZIP without a GitHub login. Private GitHub releases are available to invited accounts. The launcher executable itself is updated by downloading a new release.

## Build

Requires Windows x64, .NET 8 SDK, Node.js with npm, Python with the packages in tools/requirements.txt, and 7-Zip. Run the following in PowerShell from this repository:

    python -m pip install -r tools/requirements.txt
    .\Build-Release.ps1

The build creates the Windows ZIP in out/. The ZIP contains the launcher, the translated add-on and its catalog, third-party notices, and the extracted 7-Zip command-line tool with its corresponding source archive. Gameplay media and game data are supplied by the original base archive.

The finished add-on contains the translated main story. Additional events, quests, and short stories remain available in the original Japanese where their translation is still in progress.

## Credits

See [third-party notices](THIRD-PARTY.md) for dependencies, font sources, and redistribution notices. ReCollectioN is an unofficial fan project.
