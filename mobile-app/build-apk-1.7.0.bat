@echo off
REM Builds England Orders 1.7.0 (versionCode 12) WITHOUT push: ERP invoice link screen (England order -> ERP invoice,
REM its Builty photos go to that invoice) + Builty per-photo Share fix. Built on top of 1.6.0 (tab layout, redesign).
REM A SEPARATE APK with its own name. It refuses to run if that APK already exists, so no earlier APK is overwritten.
REM Push stays off until the England Firebase config is verified.
cd /d "%~dp0"
if exist "%USERPROFILE%\Downloads\england-orders-1.7.0-debug.apk" goto exists
set "VITE_API_BASE=https://englandwaly.com/api"
set "CI=1"
if not defined JAVA_HOME if exist "%USERPROFILE%\AndroidTools\jdk17\bin\java.exe" set "JAVA_HOME=%USERPROFILE%\AndroidTools\jdk17"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
REM Push stays OFF in this build (no Firebase config yet): the push code is never started, so it cannot crash.
set "VITE_FCM_ENABLED="
echo [1/6] Installing packages...
call npm install --no-audit --no-fund || goto fail
echo [2/6] Running the app tests...
call npm test || goto fail
echo [3/6] Building the app screens (live API, push off)...
call npm run android:sync || goto fail
echo [4/6] Checking the bundle: live API, no test server/login, no server secrets...
findstr /M /C:"127.0.0.1" /C:"localhost:8010" /C:"test_staff" /C:"test-staff-pass" /C:"private_key" /C:"service_account" "android\app\src\main\assets\public\assets\*.js" && goto badbundle
findstr /M /C:"englandwaly.com/api" "android\app\src\main\assets\public\assets\*.js" >nul || goto badbundle
echo [5/6] Building the APK...
cd android
call gradlew.bat assembleDebug || goto fail
cd ..
echo [6/6] Copying the APK to Downloads...
copy "android\app\build\outputs\apk\debug\app-debug.apk" "%USERPROFILE%\Downloads\england-orders-1.7.0-debug.apk" || goto fail
echo.
echo DONE: %USERPROFILE%\Downloads\england-orders-1.7.0-debug.apk
for %%A in ("%USERPROFILE%\Downloads\england-orders-1.7.0-debug.apk") do echo SIZE: %%~zA bytes
type "android\app\build\outputs\apk\debug\output-metadata.json" | findstr /C:"versionCode" /C:"versionName"
pause
exit /b 0
:exists
echo.
echo STOPPED: %USERPROFILE%\Downloads\england-orders-1.7.0-debug.apk already exists. Rename or move it first - nothing was built or overwritten.
pause
exit /b 1
:badbundle
echo.
echo STOPPED: the built app screens point at a local/test server, contain a test login or a server secret. Nothing was copied.
pause
exit /b 1
:fail
echo.
echo BUILD FAILED - send a screenshot of this window.
pause
exit /b 1
