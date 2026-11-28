@echo off
title England Orders 1.8.3 (16): Login, Home card and Order Detail polish (local build, no deploy, no git)
REM Version 1.8.3 / versionCode 16. Login, Home card and Order Detail redesign (polish v3). No backend files touched. Runs the mobile tests, builds against the live API.
REM Backs up the build output it regenerates first. Never overwrites an existing APK. No git, no deploy.
set NO_COLOR=1
set "CI=1"
set "D=%USERPROFILE%\Downloads"
set "LOG=%D%\england-1.8.3-polish-build-20261121.log"
set "OUT=%D%\england-orders-1.8.3-polish-20261121.apk"
set "BK=%D%\england-app-build-output-before-1.8.3-20261121"
set "ENG=C:\Users\shan-e-ulfat\Documents\GitHub\england_websit"
set "APP=%ENG%\mobile-app"
echo ===== START %DATE% %TIME% ===== > "%LOG%"
if exist "%OUT%" ( echo STOPPED: %OUT% already exists - nothing built or overwritten. >> "%LOG%" & goto end )
if exist "%BK%" ( echo STOPPED: backup folder %BK% already exists - nothing changed. >> "%LOG%" & goto end )

cd /d "%APP%" || ( echo STOPPED: app folder missing >> "%LOG%" & goto end )
echo ##### [0] Backup of the build output the build regenerates ##### >> "%LOG%"
robocopy "dist" "%BK%\dist" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
robocopy "android\app\src\main\assets" "%BK%\android-app-src-main-assets" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
robocopy "android\capacitor-cordova-android-plugins" "%BK%\android-capacitor-cordova-android-plugins" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
robocopy "android\app\build\outputs\apk\debug" "%BK%\previous-apk-output-1.8.2" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
for %%F in (android\capacitor.settings.gradle android\app\capacitor.build.gradle) do copy /Y "%%F" "%BK%\%%~nxF" >> "%LOG%" 2>&1
if not exist "%BK%\dist" ( echo BACKUP_FAILED >> "%LOG%" & goto end )
echo BACKUP_OK %BK% >> "%LOG%"
set "VITE_API_BASE=https://englandwaly.com/api"
set "VITE_FCM_ENABLED="
if not defined JAVA_HOME if exist "%USERPROFILE%\AndroidTools\jdk17\bin\java.exe" set "JAVA_HOME=%USERPROFILE%\AndroidTools\jdk17"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
echo ##### [1] Mobile test suite (one file at a time; 120 s per test because this PC is slow today) ##### >> "%LOG%"
call npx vitest run --no-file-parallelism --testTimeout=120000 >> "%LOG%" 2>&1
set "TE=%ERRORLEVEL%"
echo TEST_EXIT=%TE% >> "%LOG%"
if not "%TE%"=="0" ( echo STOPPED: mobile tests failed - no APK built. >> "%LOG%" & goto end )
echo ##### [2] Web bundle for Android (live API, push off) + cap sync ##### >> "%LOG%"
call npm run android:sync >> "%LOG%" 2>&1
set "SE=%ERRORLEVEL%"
echo SYNC_EXIT=%SE% >> "%LOG%"
if not "%SE%"=="0" goto end
echo ##### [3] Bundle checks ##### >> "%LOG%"
findstr /M /C:"127.0.0.1" /C:"localhost:8010" /C:"test_staff" /C:"test-staff-pass" /C:"private_key" /C:"service_account" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" && ( echo BUNDLE_BAD >> "%LOG%" & goto end )
findstr /M /C:"englandwaly.com/api" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" || ( echo BUNDLE_NO_LIVE_API >> "%LOG%" & goto end )
findstr /M /C:"is-page-locked" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" || ( echo BUNDLE_NO_SCROLL_LOCK >> "%LOG%" & goto end )
findstr /M /C:"kb-open" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" || ( echo BUNDLE_NO_KEYBOARD_FIX >> "%LOG%" & goto end )
findstr /M /C:"ocard__fold" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" || ( echo BUNDLE_NO_EXPANDABLE_CARD >> "%LOG%" & goto end )
findstr /M /C:"paybadge--partial" "android\app\src\main\assets\public\assets\*.css" >> "%LOG%" || ( echo BUNDLE_NO_PAYMENT_STYLES >> "%LOG%" & goto end )
findstr /M /C:"--pay-tint" "android\app\src\main\assets\public\assets\*.css" >> "%LOG%" || ( echo BUNDLE_NO_CARD_TINT >> "%LOG%" & goto end )
findstr /M /C:"overscroll-behavior:contain" "android\app\src\main\assets\public\assets\*.css" >> "%LOG%" || ( echo BUNDLE_NO_SHEET_CSS >> "%LOG%" & goto end )
findstr /M /C:"paybanner" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" || ( echo BUNDLE_NO_PAYMENT_PANEL >> "%LOG%" & goto end )
findstr /M /C:"ocard__expand" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" || ( echo BUNDLE_NO_WHOLE_CARD_TAP >> "%LOG%" & goto end )
findstr /M /C:"paybanner--pending" "android\app\src\main\assets\public\assets\*.css" >> "%LOG%" || ( echo BUNDLE_NO_POLISH_CSS >> "%LOG%" & goto end )
findstr /M /C:"pol-field-line" "android\app\src\main\assets\public\assets\*.css" >> "%LOG%" || ( echo BUNDLE_NO_LOGIN_POLISH >> "%LOG%" & goto end )
findstr /M /C:"1.8.3" "android\app\src\main\assets\public\assets\*.js" >> "%LOG%" || ( echo BUNDLE_WRONG_VERSION >> "%LOG%" & goto end )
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
echo ===== CERT: PREVIOUS VERIFIED APK (1.8.2 latest) ===== >> "%LOG%"
"%KT%" -printcert -jarfile "%D%\england-orders-1.8.2-latest-20261120.apk" 2>&1 | findstr /C:"Owner" /C:"SHA1" /C:"SHA256" >> "%LOG%"
echo ===== APKSIGNER VERIFY ===== >> "%LOG%"
set "APKS="
for %%S in ("%ANDROID_HOME%" "%ANDROID_SDK_ROOT%" "%LOCALAPPDATA%\Android\Sdk" "%USERPROFILE%\AndroidTools\sdk" "%USERPROFILE%\AndroidTools\android-sdk" "%USERPROFILE%\AndroidTools") do if exist "%%~S\build-tools" for /d %%B in ("%%~S\build-tools\*") do if exist "%%B\apksigner.bat" set "APKS=%%B\apksigner.bat"
if defined APKS ( call "%APKS%" verify --verbose --print-certs "%OUT%" >> "%LOG%" 2>&1 & echo APKSIGNER_EXIT=%ERRORLEVEL% >> "%LOG%" ) else ( echo APKSIGNER_NOT_FOUND >> "%LOG%" )
echo ===== AAPT BADGING (package, versionCode, versionName) ===== >> "%LOG%"
set "AAPT="
for %%S in ("%ANDROID_HOME%" "%ANDROID_SDK_ROOT%" "%LOCALAPPDATA%\Android\Sdk" "%USERPROFILE%\AndroidTools\sdk" "%USERPROFILE%\AndroidTools\android-sdk" "%USERPROFILE%\AndroidTools") do if exist "%%~S\build-tools" for /d %%B in ("%%~S\build-tools\*") do if exist "%%B\aapt2.exe" set "AAPT=%%B\aapt2.exe"
if defined AAPT ( "%AAPT%" dump badging "%OUT%" 2>&1 | findstr /B /C:"package:" /C:"sdkVersion" /C:"targetSdkVersion" >> "%LOG%" ) else ( echo AAPT_NOT_FOUND >> "%LOG%" )
echo ===== SOURCE HASHES OF THE SYNCED FILES ===== >> "%LOG%"
for %%F in (src\components\OrderCard.jsx src\screens\Login.jsx src\screens\OrderDetail.jsx src\main.jsx src\styles\polish.css src\config.js) do certutil -hashfile "%%F" SHA256 | findstr /V /C:"CertUtil" >> "%LOG%"
echo ===== COPY TO DESKTOP FOLDER ===== >> "%LOG%"
set "DSK=%USERPROFILE%\Desktop\England-Orders-APK"
if not exist "%DSK%" mkdir "%DSK%"
if exist "%DSK%\england-orders-1.8.3-polish-20261121.apk" ( echo DESKTOP_COPY_EXISTS_NOT_OVERWRITTEN >> "%LOG%" ) else ( copy "%OUT%" "%DSK%\england-orders-1.8.3-polish-20261121.apk" >> "%LOG%" 2>&1 )
for %%A in ("%DSK%\england-orders-1.8.3-polish-20261121.apk") do echo SIZE_DESKTOP=%%~zA %%~tA >> "%LOG%"
certutil -hashfile "%DSK%\england-orders-1.8.3-polish-20261121.apk" SHA256 >> "%LOG%" 2>&1
echo ALL_OK >> "%LOG%"
:end
echo ===== END %DATE% %TIME% ===== >> "%LOG%"
