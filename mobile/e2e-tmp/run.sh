mkdir -p e2e-out
node e2e-tmp/mock.js > e2e-out/mock.log 2>&1 &
adb install -r android/app/build/outputs/apk/release/app-release.apk
adb shell 'echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line'
adb shell am set-debug-app --persistent com.android.chrome
adb logcat -c
python3 e2e-tmp/drive.py e2e-out | tee e2e-out/result.txt
adb logcat -d -s ReactNativeJS:V AndroidRuntime:E > e2e-out/logcat.txt
cat e2e-out/mock.log; tail -40 e2e-out/logcat.txt
