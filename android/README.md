# ReCollectioN for Android

The Android launcher installs and updates the ReCollectioN viewer, fonts, and English/Russian/Spanish/French/Portuguese/Vietnamese localization on top of your user-provided local game data (`viewer/public`). Once set up, the game runs offline in Android WebView.

## Install on a phone

1. Install `ReCollectioN-Android-0.7.0.apk` (or update over a previous install) to keep your installed game files and saves. Android 8 or later and an up-to-date Android System WebView are required. Keep the same signing key when updating between builds.
2. Open **ReCollectioN**, tap **More ▾ → Choose game folder**, and select your local extracted `viewer/public` folder to import it into local app storage for offline play.
3. Tap **Install** (or **Update**) to install and verify the ReCollectioN viewer, fonts, localization add-on, and any newer Android APK update directly inside the app (preserving saves and game data). Setup runs in a foreground notification service with a **Cancel** button, so switching apps briefly does not drop progress.
4. Tap **Play** once setup finishes. Android Back opens or closes the in-game menu during a scene, returns to the previous in-game screen elsewhere, and opens the launcher from the game's home screen. **Check for updates** checks for newer localization add-on and APK updates. An existing installation can still play without visiting the update server.
5. Tap **Storage** in the launcher to inspect disk space used by installed game files, add-on data, and temporary files, clean leftover files, or reinstall viewer/add-on files while keeping saves and settings.

Android uses the same launcher screen and language choices as the Windows build. The built-in and browser modes both read the mobile viewer from the installed APK. If the bundle cannot be opened, both can start the installed add-on viewer and the launcher records the fallback in Diagnostics. Add-on updates supply the viewer scripts, fonts, and translations, and tapping **Update** also downloads, verifies, and launches installation of newer Android APK releases (Android will prompt once to allow installs from this source). Keep the same app ID and signing key between builds to retain saves and app data. A newer APK must also use a higher manifest `versionCode` for normal update installs.

In the built-in viewer, adaptive 9:16 portrait layout fills tall phone screens seamlessly while rotating to landscape automatically switches back to 3:4 (configurable in Display settings), full-screen immersive mode hides system bars, screens stay awake during Auto mode and video playback, **Render Quality** lets you pick `0.75×`, `1×`, or up to `2×` high resolution, and touch gestures let you swipe up for the Backlog, swipe down to hide UI, swipe left/right in the Gallery, or drag/pinch the Home character when UI is hidden. Export and import save backups work via Android's document picker in both built-in and browser modes. Music, voices, sound effects and video pause when the game is backgrounded or the screen is locked. Playback continues when you return.

## If the viewer turns black

Use Android Back to return to the launcher if the viewer is unresponsive. **Resume after interruption** restarts the built-in viewer from the latest autosave when a renderer interruption was recorded. **Diagnostics** shows the Android and WebView versions, memory/storage info, and recent local rendering events. Copy it to share manually if needed.

**Open in browser** starts a local server on this phone and opens the same installed game in your browser. It works offline once installed. Browser saves are separate from built-in viewer saves (use Save Export/Import in Settings to transfer backups between them). Stop the server from the app notification when finished.

## Build on Windows

Run `.\android\Build-Debug.ps1 -ViewerVersion 0.7.0` from the repository root. It uses JDK 11 and Android SDK Platform / Build Tools 31. Override `-Sdk` or `-Jdk` if they are installed elsewhere. For signed release builds, pass `-Release -Keystore <path> -KeyAlias <alias>` (passwords via `-KeystorePass`/`-KeyPass` or `RECOLLECTION_KS_PASS`/`RECOLLECTION_KEY_PASS`). The builder downloads checksum-pinned build tools and dependencies into `out/`, bundles library notices, and generates an APK and `.sha256` file. The default debug signing key is kept in the developer's Android profile outside the repository.
