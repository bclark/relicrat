#!/bin/sh
# Runs the installed instrumented tests on one emulator: ANDROID_SERIAL=emulator-55xx sh run-tests.sh [Class[#method]...]
set -eu
case "${ANDROID_SERIAL:-}" in emulator-*) ;; *) echo 'Set ANDROID_SERIAL to your emulator' >&2; exit 2 ;; esac
package=net.digitalbc.relicrat
# A second emulator uses its own fixture state: FIXTURE_PORT=38756.
adb -s "$ANDROID_SERIAL" reverse tcp:38746 "tcp:${FIXTURE_PORT:-38746}" >/dev/null
for port in 38730 38743 38744 38745; do adb -s "$ANDROID_SERIAL" reverse "tcp:$port" "tcp:$port" >/dev/null; done
[ "$#" -gt 0 ] || set -- ServerCheckTest SetupTest KeyboardTest SiteTest FilesTest \
  'CameraTest#refusalsReachTheSiteAndCanBeRetried' 'CameraTest#allowingTheCameraReadsABarcode' \
  'CameraTest#onlyVideoIsAllowed' 'CameraTest#cameraStopsInTheBackground'
failed=0
for tests in "$@"; do
  adb -s "$ANDROID_SERIAL" shell pm clear "$package" >/dev/null
  output=$(adb -s "$ANDROID_SERIAL" shell am instrument -w -e class "$package.$tests" "$package.test/androidx.test.runner.AndroidJUnitRunner")
  printf '== %s\n%s\n' "$tests" "$output" | grep -vE '^\s+at (android|java|androidx|org\.junit|dalvik|com\.android)' || true
  case "$output" in *'OK ('*) ;; *) failed=1 ;; esac
done
exit "$failed"
