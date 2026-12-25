#!/usr/bin/env bash
# Builds the web bundle, syncs it into the Android project, builds a debug APK and installs it on the USB phone.
# Usage (Git Bash): bash scripts/android-run.sh
set -e
cd "$(dirname "$0")/.."
SDK="${ANDROID_SDK:-E:/AndroidSDK/Android/Sdk}"
JBR="${JBR:-C:/PROGRA~1/Android/ANDROI~1/jbr}"
node scripts/build-web.mjs
npx cap sync android
(cd android && JAVA_HOME="$JBR" ./gradlew.bat assembleDebug --console=plain -q -Dorg.gradle.java.home="$JBR")
"$SDK/platform-tools/adb.exe" install -r android/app/build/outputs/apk/debug/app-debug.apk
"$SDK/platform-tools/adb.exe" shell monkey -p com.trimurticlinic.app -c android.intent.category.LAUNCHER 1 >/dev/null
echo "Installed and opened on the phone."
