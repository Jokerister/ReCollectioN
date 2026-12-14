# ReCollectioN for Android — preview

The Android launcher uses the same release catalog as the Windows launcher. It downloads and verifies both upstream base volumes, unpacks the game assets, and installs the ReCollectioN viewer, fonts and English/Russian translation. Once installed, the game runs offline in Android WebView.

## Install on a phone

1. Install `ReCollectioN-Android-0.2.7-preview.apk` over the previous preview to keep your installed base and saves. Android 8 or later and an up-to-date Android System WebView are required. The preview uses the same local Android debug signing key as the previous APK.
2. Open **ReCollectioN** and tap **Install game**. The base download is about 3.05 GB. Have about 8 GB free for downloading and unpacking. Keep the app open during installation. If a download is interrupted, tap **Install game** again to resume the remaining bytes.
3. Tap **Play offline**. Android Back opens or closes the in-game menu during a scene, returns to the previous in-game screen elsewhere, and opens the launcher from the game's home screen. **Check for updates** installs newer catalog content after verifying it. An existing installation can still play without visiting the update server.
4. To reuse an existing base, tap **Import an extracted base** instead and select `viewer/public`. Then tap **Install game** to download only the viewer and the translation. Files are copied into local app storage for offline play.

Android uses the same launcher screen and language choices as the Windows build. The launcher updates the base, viewer and translation. The built-in and browser modes both read the mobile viewer from the installed APK. If the bundle cannot be opened, both can start the installed add-on viewer and the launcher records the fallback in Diagnostics. Add-on updates still supply the game data, fonts and translations. Install a new APK manually to update the native launcher itself. Keep the same app ID and signing key between preview builds to retain saves and app data. A newer APK must also use a higher manifest `versionCode` for normal update installs.

Music, voices, sound effects and video pause when the game is backgrounded or the screen is locked. Playback continues when you return.

## If the viewer turns black

Use Android Back to return to the launcher if the viewer is unresponsive. **Resume after interruption** restarts the built-in viewer from the latest autosave when a renderer interruption was recorded. **Diagnostics** shows the Android and WebView versions and recent local rendering events. Copy it to share manually if needed.

**Open in browser** starts a local server on this phone and opens the same installed game in your browser. It works offline once installed. Browser saves are separate from built-in viewer saves. Stop the server from the app notification when finished. See the [Android release checklist](ROADMAP.md) for the current testing priorities.

## Build on Windows

Run `.\android\Build-Debug.ps1` from the repository root. It uses JDK 11 and Android SDK Platform / Build Tools 31. Override `-Sdk` or `-Jdk` if they are installed elsewhere. The builder downloads checksum-pinned build tools and dependencies into `out/`, bundles library notices, and generates an APK and `.sha256` file. The default debug signing key is kept in the developer's Android profile outside the repository.
