# RelicRat for Android

A thin Kotlin shell around the owner's own RelicRat web app. It has no domain
logic; see [ADR 0014](../../docs/decisions/0014-android-shell.md). Owners read
[the app guide](../../docs/android-app.md). Not released yet.

| File | Purpose |
| --- | --- |
| `MainActivity.kt` | Screens, WebView, Back, camera, files, saving, printing |
| `ServerAddress.kt` | Address parsing, and which links stay in the app |
| `ServerCheck.kt` | Tries an address before keeping it |
| `PageBridge.kt` | Passes `print()` and `blob:` downloads from the page |
| `Downloads.kt`, `FileNames.kt`, `Contracts.kt` | Saving and choosing files |
| `buildSrc/.../SigningValues.kt` | Reads release signing values from outside the repository |

## Build

You need JDK 21 and an Android SDK with platform `android-37.0` and build tools
`36.1.0`. Set `JAVA_HOME` and `ANDROID_HOME`, then:

```sh
./gradlew assembleDebug
./gradlew assembleRelease   # app/build/outputs/apk/release/app-release-unsigned.apk
```

The Gradle wrapper checks its download, and every library version is pinned in
`gradle/libs.versions.toml`.

- **minSdk 29** (Android 10): the oldest version that still receives current
  WebView releases.
- **targetSdk 36**: targeting 37 needs the `ACCESS_LOCAL_NETWORK` permission before
  a home-network address opens.

## Test

```sh
./gradlew -p buildSrc test
./gradlew testDebugUnitTest lintDebug lintRelease
```

The instrumented tests change device settings and clear app data, so use an
emulator only, and name it in every command. They need a disposable stack
from `infra/docker/compose.web-test.yaml` on `127.0.0.1:38730` (origin
`http://127.0.0.1:38730`) and a second web container on `127.0.0.1:38731` (origin
`https://localhost:38743`). Keep the Compose override and the test files outside
the repository. Never use a real server.

```sh
sh test-support/certificates.sh YOUR_TEST_DIRECTORY/certs
python3 test-support/barcode.py YOUR_TEST_DIRECTORY/barcode.png
node test-support/seed.mjs
node test-support/fixtures.mjs YOUR_TEST_DIRECTORY/certs   # leave running

emulator -avd YOUR_AVD -read-only -no-snapshot -port 5580 \
  -camera-back imagefile:YOUR_TEST_DIRECTORY/barcode.png

RELICRAT_DEBUG_RES=YOUR_TEST_DIRECTORY/certs/res ./gradlew assembleDebug assembleDebugAndroidTest
adb -s emulator-5580 install -r app/build/outputs/apk/debug/app-debug.apk
adb -s emulator-5580 install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
ANDROID_SERIAL=emulator-5580 sh test-support/run-tests.sh
```

`OldWebViewTest` needs an Android 10 emulator whose WebView was never updated and is
skipped elsewhere. On that emulator run only it, `KeyboardTest` and
`ServerCheckTest`: the app refuses to open the site there.

`RELICRAT_DEBUG_RES` makes that one debug build trust the throwaway certificate.
Release builds trust only the certificates Android ships with.

## Sign a release

Create the key once, outside the repository, and back it up. Android accepts an
update only if it is signed with the same key.

```sh
keytool -genkeypair -keystore YOUR_PRIVATE_DIRECTORY/YOUR_KEY.keystore \
  -alias YOUR_ALIAS -keyalg RSA -keysize 4096 -validity 10000
```

Supply all four values in one of two ways:

- Environment variables `RELICRAT_SIGNING_STORE_FILE`,
  `RELICRAT_SIGNING_STORE_PASSWORD`, `RELICRAT_SIGNING_KEY_ALIAS` and
  `RELICRAT_SIGNING_KEY_PASSWORD`.
- `RELICRAT_SIGNING_PROPERTIES` with the absolute path of a private properties file
  containing `storeFile`, `storePassword`, `keyAlias` and `keyPassword`. Use forward
  slashes in paths, also on Windows.

Then run `./gradlew assembleRelease` and check `app-release.apk`:

```sh
apksigner verify --print-certs app/build/outputs/apk/release/app-release.apk
sha256sum app/build/outputs/apk/release/app-release.apk
```

With no values the release is unsigned. With only some, the build stops and names
the missing ones. Values are never printed.

## Version

Before each release, raise `versionCode` by one and set `versionName` in
`app/build.gradle.kts`. Android refuses an update with a lower `versionCode`.
