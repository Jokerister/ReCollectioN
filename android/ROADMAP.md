# Android release checklist

## 1. Confirm the black screen is resolved

- Install the latest preview over the previous one. Test the start of Chapter 2 in the built-in viewer on the phone that showed the problem. Tap through the first few lines, open and close the in-game menu, and try Android Back.
- If the screen goes black again, return to the launcher and copy **Diagnostics**. Record the first line or menu action that triggered it. Try the same scene with **Open in browser** to distinguish a WebView/compositor issue from a viewer or script issue.
- Confirm WebView recovery resumes the latest autosaved line without a reinstall. The physical phone result is required before considering the bug resolved.

## 2. Make the mobile viewer usable day to day

- Verify taps, scrolling and choice gestures on a small portrait display. Give Story, Menu, Backlog and Settings large touch targets and check system gesture insets in portrait and landscape.
- Test the opening video, voice, BGM and subtitles. Check that audio and playback recover after screen lock, switching apps, and returning from an interruption.
- Verify autosave, manual saves, quick save/load, and restoring after Android terminates the process. Save export/import now uses Android's document picker in WebView so backups can be shared between the browser and built-in viewer.

## 3. Make installation and updates reliable

- Test a fresh multi-part download with Wi-Fi interruption, insufficient free space, app termination, and retry. Existing installs must still open offline if an update is unavailable.
- Test an older base/add-on upgrading to a new version while preserving saves. Check interrupted unpacking and recovery. Storage management and temp cleanup are available from **Storage** in the launcher.
- Long downloads and base imports now run inside `InstallService` (a foreground notification service with cancellation). Verify on-device across backgrounding and network drops. Native APK updates still use manual installation.

## 4. Prepare a public beta after device testing

- Test a clean install and an upgrade on at least two phones with different Android/WebView versions and hardware. The release gate is successful launch, a voiced scene, a video, a choice, menu/back navigation, and save/restore on those devices.
- Choose a stable release signing identity (supported via `Build-Debug.ps1 -Release -Keystore ...`), document how it relates to preview signing, and verify a signed upgrade before publishing. Publish the APK, SHA-256, and a known-issues note together.
