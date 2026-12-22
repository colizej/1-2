#!/bin/sh
# Собрать и подписать Android-приложение (TWA) → android/dist/
#   sh scripts/android/build.sh
# Перед новой версией поднять appVersionCode (+1) и appVersionName в
# android/twa-manifest.json и android/app/build.gradle (versionCode/versionName).
#
# Инструменты — в ~/.bubblewrap (JDK 17, Android SDK), ключ подписи — в
# ~/.config/odin-dva-android/ (keystore + пароль). Ключ НЕ терять и не коммитить:
# без него новую версию в RuStore/Google Play не выпустить.
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
KEYDIR="$HOME/.config/odin-dva-android"
KS="$KEYDIR/odin-dva.keystore"
PW="$(cat "$KEYDIR/keystore-password.txt")"
export JAVA_HOME="$HOME/.bubblewrap/jdk/Contents/Home"
export ANDROID_HOME="$HOME/.bubblewrap/android_sdk" ANDROID_SDK_ROOT="$HOME/.bubblewrap/android_sdk"
BT="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"

cd "$ROOT/android"
./gradlew --no-daemon -q assembleRelease bundleRelease

VER="$(sed -n 's/.*"appVersionName": "\([^"]*\)".*/\1/p' twa-manifest.json)"
mkdir -p dist
APK="dist/odin-dva-$VER.apk"
AAB="dist/odin-dva-$VER.aab"

"$BT/zipalign" -f -p 4 app/build/outputs/apk/release/app-release-unsigned.apk dist/aligned.apk
"$BT/apksigner" sign --ks "$KS" --ks-key-alias odin-dva --ks-pass "pass:$PW" --key-pass "pass:$PW" --out "$APK" dist/aligned.apk
rm -f dist/aligned.apk "$APK.idsig"
"$BT/apksigner" verify --print-certs "$APK" | grep -E 'Signer #1 certificate (DN|SHA-256)'

cp app/build/outputs/bundle/release/app-release.aab "$AAB"
"$JAVA_HOME/bin/jarsigner" -keystore "$KS" -storepass "$PW" -keypass "$PW" -sigalg SHA256withRSA -digestalg SHA-256 "$AAB" odin-dva >/dev/null
"$JAVA_HOME/bin/jarsigner" -verify "$AAB" >/dev/null && echo "AAB подписан"

ls -la "$APK" "$AAB"
