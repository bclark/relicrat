# RelicRat for Android

> **Not released yet.** There is no APK to download. This page describes how the
> app will work once a release exists.

The app shows your own RelicRat full screen on an Android phone. It has no
collection of its own: everything stays on your server, and the app itself sends
nothing anywhere else. There are no accounts, ads or usage statistics.

## What you need

- A running RelicRat server and your owner password.
- An address for it that your phone can open. It must start with `https://` and
  have a certificate Android trusts, for example through a private Tailscale
  address. See [private phone access](private-phone-access.md).
- Android 10 or later, with Android System WebView or Chrome kept up to date in the
  Play Store. If it is too old for RelicRat, the app says so before it opens your
  server.

For testing over a USB cable, `http://127.0.0.1` and `http://localhost` also work
with `adb reverse`, as in the [Linux install guide](linux-compose-install.md).

## Install

1. On your phone, open the project's GitHub releases page and download the APK
   and its published SHA-256.
2. Compare the checksum. On a computer:
   - Linux: `sha256sum YOUR_DOWNLOADED_FILE.apk`
   - macOS: `shasum -a 256 YOUR_DOWNLOADED_FILE.apk`
   - Windows PowerShell: `Get-FileHash YOUR_DOWNLOADED_FILE.apk`

   If it differs from the release page, delete the file.
3. Open the APK. Android asks once whether your browser or file app may install
   apps. You can turn that off again afterwards.
4. Open RelicRat, enter your server address and choose **Connect**. Then sign in.

## Update

Download the newer APK, check it the same way and open it. Android keeps your
server address and sign-in. It refuses an update signed with a different key. If
that happens, check that the file came from the project's releases page.

## Change server

Touch and hold the RelicRat icon on your home screen and choose **Change server**.
The same choice is on the screen that appears when your server can't be opened.
The app asks first, then removes its cookies and saved data for the old server.
Your collection on the server stays as it is. To end the session on the server as
well, use **Sign out** in RelicRat before you change.

## Good to know

- **Camera.** Android asks the first time you scan a barcode or take a photo. The
  app never asks for the microphone. If you refused, turn Camera on under the
  app's Permissions in Android settings.
- **Files.** Exports and prompts open Android's save screen, where you choose the
  place. Location labels open Android's print screen.
- **Changing server during a download** forgets the unfinished file.
- **Links** to other websites open in your browser.
- **Unsaved work.** Leaving the app with Back or Home keeps the page as it was.
  Android may close the app in the background when it needs memory. The page then
  loads again, and anything you had not saved is gone.
- **Pictures** you take for an upload wait in the app's private storage and are
  removed the next time the app starts.
- **Backups.** Android does not back up or transfer the app's data. On a new
  phone, enter the address and sign in again.

## Limits

- It needs a connection to your server. It has no offline mode, notifications or
  background sync.
- It connects to one server at a time.
- Certificates you installed on the phone yourself are not accepted. Use one that
  Android trusts by itself.
