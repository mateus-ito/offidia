# Offidia for Android

The Capacitor app bundles the Offidia editor. Use **Edit** to edit a document or change a page's favorites status. Open the workspace name in the sidebar, or use **More → Document settings**, to switch documents. Choose **클라우드 / 파일 / WebDAV에 연결…** for connection and sync actions. **파일을 새 문서로 열기…** opens Android's system file picker and accepts Offidia HTML and JSON.

WebDAV accepts a direct HTTPS URL to an Offidia file. Basic authentication is optional. To connect a document already on the device, select it and use **이 문서를 WebDAV에 연결…** with the URL of the same Offidia document. Disconnecting keeps the local copy. Automatic sync checks for updates at startup, on foreground return, and every 30 seconds while the app is visible. Uploads to an existing URL use a strong ETag and conditional PUT. If the server version changes before upload, the app keeps the pending local edits and leaves the server file intact.

The app stores document snapshots in private files and uses Capacitor Preferences for the library, current page, edit mode, and settings. Android Keystore protects the encryption key for WebDAV credentials. Dropbox and Google Drive appear in the shared Offidia menus. Their Android authentication and restart behavior, Android file exports, and background sync have not been verified.

From `mobile/` on Windows, with the Android SDK and Android CLI available:

```powershell
npm.cmd ci
npm.cmd run sync:android
Set-Location android
.\gradlew.bat :app:assembleDebug
android run --apks=app/build/outputs/apk/debug/app-debug.apk --activity=tc.wo.limdh.offidia.MainActivity
```

The debug build accepts unauthenticated HTTP on `127.0.0.1` for an emulator fixture forwarded with `adb reverse`. Use HTTPS for a real WebDAV connection.

## Reminder notifications

Date reminders arrive as Android notifications, also while the app is closed. There is no server: `viewer.js` hands the reminders of every document on the device to `OffidiaReminders.java`, and `ReminderReceiver.java` stores them, keeps an alarm for the earliest one, and sets the alarms again after a reboot, an app update, or a clock or time zone change. Tapping a notification opens its document, page, and block. Confirming a reminder in the app removes its notification.

The app asks for the notification permission the first time you set a reminder in it. **Settings → General → Notifications** turns the notifications on or off. By default the alarms are inexact and can be some minutes late. Allow **Alarms & reminders** there to get them on time. A document you only opened through Dropbox or Google Drive, without a copy on the device, has no notifications.

## Versions and updates

`build.mjs` writes `www/version.json`, and `android/app/build.gradle` reads it: `versionName` is the bundled editor's version (`1.4.<revision count>`) and `versionCode` is the revision count, so each commit raises both.

The editor is part of the app, so the update badge offers a new app rather than a new HTML file (`src/js/app-update.js`, native side `OffidiaUpdate.java`). An install from Google Play asks Google Play for updates and runs its immediate in-app update. If that cannot start, it opens the app's Play Store page. Google Play policy keeps a Play install from updating itself from elsewhere. Any other install, such as a release APK or a debug build, checks GitHub releases and opens the release's `offidia.apk` in the browser.

The Publish command (`tools/release.mjs`) attaches a signed release APK to every GitHub release as `offidia.apk`. From the same build it makes the Google Play bundle and keeps it on your PC as `~/offidia-release/offidia-<version>.aab` (`--aab-dir` to change the folder, `--no-aab` to skip it). The bundle is never uploaded to GitHub; you upload it to the Play Console yourself. Its `versionCode` matches the GitHub release. The Publish log prints the bundle's path. To build either one yourself:

```powershell
$env:OFFIDIA_ANDROID_KEYSTORE = 'C:\path\to\upload.p12'
$env:OFFIDIA_ANDROID_KEY_ALIAS = 'offidia-upload'
$env:OFFIDIA_ANDROID_KEYSTORE_PASSWORD = '...'   # or OFFIDIA_ANDROID_KEYSTORE_PASSWORD_DPAPI = a ConvertFrom-SecureString file
node tools/android-apk.mjs --out offidia.apk     # from the repository root
node tools/android-apk.mjs --aab offidia.aab     # the Play bundle (both flags together build once)
```

The script checks the result before it copies it: the package name, the version, and that the bundle is signed with the same key as the APK. Without these variables, release builds stay unsigned as before. Android installs an APK over the app only when both have the same signature, so an APK signed with the upload key does not replace a Play install that Google Play re-signs.
