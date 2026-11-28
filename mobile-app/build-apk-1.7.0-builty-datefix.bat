@echo off
title England Orders APK 1.7.0 build: Builty + date-filter fixes (no deploy, no git)
REM Builds a debug APK from the CURRENT local mobile-app (version unchanged: 1.7.0 / versionCode 12), live API.
REM Backs up the build-output folders it will regenerate first. Never overwrites an existing APK. No git, no deploy.
set NO_COLOR=1
set "CI=1"
set "D=%USERPROFILE%\Downloads"
set "LOG=%D%\england-apk-builty-datefix-20261118.log"
set "OUT=%D%\england-orders-latest-builty-datefix.apk"
set "BK=%D%\england-app-before-apk-builty-datefix-20261118"
set "APP=C:\Users\shan-e-ulfat\Documents\GitHub\england_websit\mobile-app"
echo ===== START %DATE% %TIME% ===== > "%LOG%"
if exist "%OUT%" ( echo STOPPED: %OUT% already exists - nothing built or overwritten. >> "%LOG%" & goto end )
if exist "%BK%" ( echo STOPPED: backup folder %BK% already exists - nothing changed. >> "%LOG%" & goto end )
cd /d "%APP%" || ( echo STOPPED: app folder missing >> "%LOG%" & goto end )
echo ##### [0] Backup of the folders/files the build regenerates ##### >> "%LOG%"
robocopy "dist" "%BK%\dist" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
robocopy "android\app\src\main\assets" "%BK%\android-app-src-main-assets" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
robocopy "android\capacitor-cordova-android-plugins" "%BK%\android-capacitor-cordova-android-plugins" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
robocopy "android\app\build\outputs\apk\debug" "%BK%\previous-apk-output" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
for %%F in (android\capacitor.settings.gradle android\app\capacitor.build.gradle android\app\src\main\AndroidManifest.xml android\app\build.gradle package.json package-lock.json) do copy /Y "%%F" "%BK%\%%~nxF" >> "%LOG%" 2>&1
if not exist "%BK%\dist" ( echo BACKUP_FAILED >> "%LOG%" & goto end )
echo BACKUP_OK %BK% >> "%LOG%"
set "VITE_API_BASE=https://englandwaly.com/api"
set "VITE_FCM_ENABLED="
if not defined JAVA_HOME if exist "%USERPROFILE%\AndroidTools\jdk17\bin\java.exe" set "JAVA_HOME=%USERPROFILE%\AndroidTools\jdk17"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
echo ##### [1] Mobile test suite (one file at a time; this PC's documented stable mode) ##### >> "%LOG%"
call npx vitest run --no-file-parallelism >> "%LOG%" 2>&1
set "TE=%ERRORLEVEL%"
echo TEST_EXIT=%TE% >> "%LOG%"
if not "%TE%"=="0" ( echo STOPPED: tests failed - no APK built. >> "%LOG%" & goto end )
echo ##### [2] Web bundle for Android (live API, push off) + cap sync ##### >> "%LOG%"
call npm run android:sync >> "%LOG%" 2>&1
set "SE=%ERRORLEVEL%"
echo SYNC_EXIT=%SE% >> "%LOG%"
if not "%SE%"=="0" goto end
echo ##### [3] Bundle checks ##### >> "%LOG%"
findstr /M /C:"127.0.0.1" /C:"localhost:8010" /C:"test_staff" /C:"test-staff-pass" /C:"private_key" /C:"service_account" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" && ( echo BUNDLE_BAD >> "%LOG%" & goto end )
findstr /M /C:"englandwaly.com/api" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" || ( echo BUNDLE_NO_LIVE_API >> "%LOG%" & goto end )
echo BUNDLE_OK >> "%LOG%"
echo ##### [4] Gradle assembleDebug ##### >> "%LOG%"
cd android
call gradlew.bat assembleDebug --console=plain >> "%LOG%" 2>&1
set "GE=%ERRORLEVEL%"
cd ..
echo GRADLE_EXIT=%GE% >> "%LOG%"
if not "%GE%"=="0" goto end
echo ##### [5] Copy to Downloads + verify ##### >> "%LOG%"
copy "android\app\build\outputs\apk\debug\app-debug.apk" "%OUT%" >> "%LOG%" 2>&1
echo COPY_EXIT=%ERRORLEVEL% >> "%LOG%"
type "android\app\build\outputs\apk\debug\output-metadata.json" >> "%LOG%"
for %%A in ("android\app\build\outputs\apk\debug\app-debug.apk") do echo SIZE_BUILD=%%~zA %%~tA >> "%LOG%"
for %%A in ("%OUT%") do echo SIZE_DOWNLOADS=%%~zA %%~tA >> "%LOG%"
certutil -hashfile "android\app\build\outputs\apk\debug\app-debug.apk" SHA256 >> "%LOG%" 2>&1
certutil -hashfile "%OUT%" SHA256 >> "%LOG%" 2>&1
set "KT=keytool"
if defined JAVA_HOME set "KT=%JAVA_HOME%\bin\keytool.exe"
echo ===== CERT: NEW APK ===== >> "%LOG%"
"%KT%" -printcert -jarfile "%OUT%" 2>&1 | findstr /C:"Owner" /C:"SHA1" /C:"SHA256" >> "%LOG%"
echo ===== CERT: PREVIOUS 1.7.0 APK ===== >> "%LOG%"
"%KT%" -printcert -jarfile "%D%\england-orders-1.7.0-debug.apk" 2>&1 | findstr /C:"Owner" /C:"SHA1" /C:"SHA256" >> "%LOG%"
echo ALL_OK >> "%LOG%"
:end
echo ===== END %DATE% %TIME% ===== >> "%LOG%"
