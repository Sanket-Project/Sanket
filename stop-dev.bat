@echo off
REM Closes the three PRISMA dev windows by their titles.

echo Stopping PRISMA dev services...
taskkill /FI "WINDOWTITLE eq PRISMA backend :8000*"  /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq PRISMA ml-api :8001*"   /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq PRISMA worker*"          /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq PRISMA frontend :5173*" /F >nul 2>&1
echo Done.
