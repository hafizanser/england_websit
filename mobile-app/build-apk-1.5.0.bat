@echo off
REM Builds England Orders 1.5.0 (versionCode 10): Firebase push notifications on top of the 1.4.0 inbox.
REM A SEPARATE APK - never overwrites the earlier APKs in Downloads.
REM Needs the England Firebase app config at android\app\google-services.json (package com.englandbymt.orders).
REM Without it this script STOPS: an APK with push switched on but no Firebase config would crash.
cd /d "%~dp0"
set "VITE_API_BASE=https://englandwaly.com/api"
set "CI=1"
if not defined JAVA_HOME if exist "%USERPROFILE%\AndroidTools\jdk17\bin\java.exe" set "JAVA_HOME=%USERPROFILE%\AndroidTools\jdk17"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
echo [0/6] Checking the Firebase app config...
if not exist "android\app\google-services.json" goto nofirebase
findstr /C:"\"package_name\": \"com.englandbymt.orders\"" "android\app\google-services.json" >nul || goto wrongfirebase
findstr /C:"\"project_id\"" "android\app\google-services.json" >nul || goto wrongfirebase
findstr /C:"private_key" "android\app\google-services.json" >nul && goto secretinapp
set "VITE_FCM_ENABLED=1"
echo [1/6] Installing packages (adds the push plugin)...
call npm install --no-audit --no-fund || goto fail
echo [2/6] Running the app tests...
call npm test || goto fail
echo [3/6] Building the app screens (live API, push on)...
call npm run android:sync || goto fail
echo [4/6] Checking the bundle: live API, no test server/login, no server secrets...
findstr /M /C:"127.0.0.1" /C:"localhost:8010" /C:"test_staff" /C:"test-staff-pass" /C:"private_key" /C:"service_account" "android\app\src\main\assets\public\assets\*.js" && goto badbundle
findstr /M /C:"englandwaly.com/api" "android\app\src\main\assets\public\assets\*.js" >nul || goto badbundle
echo [5/6] Building the APK...
cd android
call gradlew.bat assembleDebug || goto fail
cd ..
echo [6/6] Copying the APK to Downloads...
copy /Y "android\app\build\outputs\apk\debug\app-debug.apk" "%USERPROFILE%\Downloads\england-orders-1.5.0-push-debug.apk" || goto fail
echo.
echo DONE: %USERPROFILE%\Downloads\england-orders-1.5.0-push-debug.apk
for %%A in ("%USERPROFILE%\Downloads\england-orders-1.5.0-push-debug.apk") do echo SIZE: %%~zA bytes
type "android\app\build\outputs\apk\debug\output-metadata.json" | findstr /C:"versionCode" /C:"versionName"
pause
exit /b 0
:nofirebase
echo.
echo STOPPED: android\app\google-services.json is missing. Download it from the England Firebase project
echo (Android app com.englandbymt.orders) and put it in mobile-app\android\app\. Nothing was built.
pause
exit /b 1
:wrongfirebase
echo.
echo STOPPED: google-services.json is not for package com.englandbymt.orders. Nothing was built.
pause
exit /b 1
:secretinapp
echo.
echo STOPPED: that file contains a private key - it is the SERVER service-account key, not the app config.
echo Do NOT put it in the app. Use google-services.json from Project settings, Your apps, Android. Nothing was built.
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
