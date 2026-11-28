@echo off
title Copy England Orders APK to Desktop\England-Orders-APK (no build, no delete, no overwrite)
set "D=%USERPROFILE%\Downloads"
set "SRC=%D%\england-orders-1.7.0-filter-scroll-20261119.apk"
set "BUILT=C:\Users\shan-e-ulfat\Documents\GitHub\england_websit\mobile-app\android\app\build\outputs\apk\debug\app-debug.apk"
set "DIR=%USERPROFILE%\Desktop\England-Orders-APK"
set "DST=%DIR%\england-orders-1.7.0-filter-scroll-20261119.apk"
set "LOG=%D%\england-apk-desktop-copy-20261119.log"
echo ===== START %DATE% %TIME% ===== > "%LOG%"
if not exist "%SRC%" ( echo STOPPED: Downloads APK missing: %SRC% >> "%LOG%" & goto end )
if exist "%DST%" ( echo STOPPED: %DST% already exists - not overwritten. >> "%LOG%" & goto show )
if not exist "%DIR%" mkdir "%DIR%"
copy /-Y "%SRC%" "%DST%" >> "%LOG%" 2>&1
echo COPY_EXIT=%ERRORLEVEL% >> "%LOG%"
:show
for %%A in ("%SRC%") do echo SIZE_DOWNLOADS=%%~zA %%~tA >> "%LOG%"
for %%A in ("%DST%") do echo SIZE_DESKTOP=%%~zA %%~tA >> "%LOG%"
for %%A in ("%BUILT%") do echo SIZE_BUILD_OUTPUT=%%~zA %%~tA >> "%LOG%"
certutil -hashfile "%SRC%" SHA256 >> "%LOG%" 2>&1
certutil -hashfile "%DST%" SHA256 >> "%LOG%" 2>&1
certutil -hashfile "%BUILT%" SHA256 >> "%LOG%" 2>&1
echo DONE >> "%LOG%"
start "" explorer "%DIR%"
:end
echo ===== END %DATE% %TIME% ===== >> "%LOG%"
