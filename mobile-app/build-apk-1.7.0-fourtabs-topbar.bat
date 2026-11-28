@echo off
title England Orders 1.7.0: four date tabs + top bar + camera restart fix (local build, no deploy, no git)
REM Version unchanged (1.7.0 / versionCode 12). Runs backend + mobile tests, builds the APK against the live API.
REM Backs up the build output it regenerates first. Never overwrites an existing APK. No git, no deploy.
set NO_COLOR=1
set "CI=1"
set "D=%USERPROFILE%\Downloads"
set "LOG=%D%\england-fourtabs-topbar-build-20261119.log"
set "OUT=%D%\england-orders-1.7.0-fourtabs-topbar-20261119.apk"
set "BK=%D%\england-app-build-output-before-fourtabs-20261119"
set "ENG=C:\Users\shan-e-ulfat\Documents\GitHub\england_websit"
set "APP=%ENG%\mobile-app"
echo ===== START %DATE% %TIME% ===== > "%LOG%"
if exist "%OUT%" ( echo STOPPED: %OUT% already exists - nothing built or overwritten. >> "%LOG%" & goto end )
if exist "%BK%" ( echo STOPPED: backup folder %BK% already exists - nothing changed. >> "%LOG%" & goto end )

echo ##### [A] Backend tests (local only; nothing deployed) ##### >> "%LOG%"
set "PHP_INI_SCAN_DIR=%D%\php-test-ini"
set "OPENSSL_CONF=C:\xampp\php\extras\ssl\openssl.cnf"
cd /d "%ENG%\backend_laravel"
call php artisan test --colors=never --filter="OrderAppApiTest|ErpSalesAppTest" >> "%LOG%" 2>&1
echo BACKEND_TARGETED_EXIT=%ERRORLEVEL% >> "%LOG%"
call php artisan test --colors=never >> "%LOG%" 2>&1
echo BACKEND_FULL_EXIT=%ERRORLEVEL% >> "%LOG%"

cd /d "%APP%" || ( echo STOPPED: app folder missing >> "%LOG%" & goto end )
echo ##### [0] Backup of the build output the build regenerates ##### >> "%LOG%"
robocopy "dist" "%BK%\dist" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
robocopy "android\app\src\main\assets" "%BK%\android-app-src-main-assets" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
robocopy "android\capacitor-cordova-android-plugins" "%BK%\android-capacitor-cordova-android-plugins" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
robocopy "android\app\build\outputs\apk\debug" "%BK%\previous-apk-output" /E /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
for %%F in (android\capacitor.settings.gradle android\app\capacitor.build.gradle) do copy /Y "%%F" "%BK%\%%~nxF" >> "%LOG%" 2>&1
if not exist "%BK%\dist" ( echo BACKUP_FAILED >> "%LOG%" & goto end )
echo BACKUP_OK %BK% >> "%LOG%"
set "VITE_API_BASE=https://englandwaly.com/api"
set "VITE_FCM_ENABLED="
if not defined JAVA_HOME if exist "%USERPROFILE%\AndroidTools\jdk17\bin\java.exe" set "JAVA_HOME=%USERPROFILE%\AndroidTools\jdk17"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
echo ##### [1] Mobile test suite (one file at a time) ##### >> "%LOG%"
call npx vitest run --no-file-parallelism >> "%LOG%" 2>&1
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
"%KT%" -printcert -jarfile "%D%\england-orders-latest-builty-datefix.apk" 2>&1 | findstr /C:"Owner" /C:"SHA1" /C:"SHA256" >> "%LOG%"
echo ===== APKSIGNER VERIFY ===== >> "%LOG%"
set "APKS="
for %%S in ("%ANDROID_HOME%" "%ANDROID_SDK_ROOT%" "%LOCALAPPDATA%\Android\Sdk" "%USERPROFILE%\AndroidTools\sdk" "%USERPROFILE%\AndroidTools\android-sdk" "%USERPROFILE%\AndroidTools") do if exist "%%~S\build-tools" for /d %%B in ("%%~S\build-tools\*") do if exist "%%B\apksigner.bat" set "APKS=%%B\apksigner.bat"
if defined APKS ( call "%APKS%" verify --verbose --print-certs "%OUT%" >> "%LOG%" 2>&1 & echo APKSIGNER_EXIT=%ERRORLEVEL% >> "%LOG%" ) else ( echo APKSIGNER_NOT_FOUND >> "%LOG%" )
echo ALL_OK >> "%LOG%"
:end
echo ===== END %DATE% %TIME% ===== >> "%LOG%"
