pip install -q pillow --break-system-packages
mkdir -p e2e-out
node e2e-tmp/mock.js > e2e-out/mock.log 2>&1 &
adb install -r app-release.apk
adb shell 'echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line'
adb shell am set-debug-app --persistent com.android.chrome
adb shell settings put secure immersive_mode_confirmations confirmed
adb shell settings put global hide_error_dialogs 1
sleep 45
adb logcat -c
python3 e2e-tmp/drive.py e2e-out | tee e2e-out/result.txt
adb logcat -d -s ReactNativeJS:V AndroidRuntime:E > e2e-out/logcat.txt
cat e2e-out/mock.log; grep -v 'URI scheme\|Using .zeroplastic' e2e-out/logcat.txt | tail -40
