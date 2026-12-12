**Thank you to [Kumiko7](https://github.com/Kumiko7), creator of [rezelos-port](https://github.com/Kumiko7/rezelos-port), for reconstructing and preserving Re:Zero Lost in Memories. ReCollectioN builds on that work.**

# Re:Zero Lost in Memories — ReCollectioN

A fan-made Windows edition of the offline story viewer with English and Russian localization and a desktop launch experience.

## Highlights

- English and Russian translations for all 724 playable sections (268 main-story sections plus 456 side-story, event, and quest sections), with the Japanese original available at any time.
- A redesigned desktop home screen, a readable autosave preview, fullscreen play, and a Classic Main Menu option.
- Localized video subtitles, readable story stats, automatic text fitting for choices, and portable saves.
- One launch screen for installation, download progress, automatic add-on and launcher updates, and Play. Interrupted downloads can resume.
- The launch screen uses the Windows display language when it is English, Russian, or Japanese. You can select a different language on the launch screen.

## Play on Windows

1. Download the release archive (`ReCollectioN-0.3.4-win-x64.zip`) from Releases or a friend invite link.
2. Extract the entire ZIP to a writable folder and run **ReCollectioN.exe**. Windows x64 and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) are required.
3. On the launch screen, choose **Install**. The launcher downloads the two parts of the [Kumiko7 v1.2 base archive](https://github.com/Kumiko7/rezelos-port/releases/tag/v1.2), checks their SHA-256 hashes, and installs the add-on. If the base game is already extracted, choose **Choose game folder** first. Allow about 8 GB of free space for the downloaded and extracted base.
4. Choose **Play** when installation completes. The installed game can run offline. When updates are published, the launch screen downloads new translation packages and launcher updates automatically while keeping your installed base game and saves intact.

Your installation and save profile live in the Local folder next to the launcher. Keep that folder when moving the installation.

## Build

Requires Windows x64, .NET 8 SDK, Node.js with npm, Python with the packages in tools/requirements.txt, and 7-Zip. Run the following in PowerShell from this repository:

    python -m pip install -r tools/requirements.txt
    .\Build-Release.ps1

The build creates the Windows ZIP in out/. The ZIP contains the launcher, the translated add-on and its catalog, third-party notices, and the extracted 7-Zip command-line tool with its corresponding source archive. Gameplay media and game data are supplied by the original base archive.

Remaining untranslated side stories stay available in the original Japanese until their translation updates are released.

## Credits

See [third-party notices](THIRD-PARTY.md) for dependencies, font sources, and redistribution notices. ReCollectioN is an unofficial fan project.
