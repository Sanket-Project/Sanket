@echo off
title Prisma — Rebuild Frontend
cd /d C:\Users\admin\Desktop\Prisma
echo Rebuilding frontend container (Vite build + nginx)...
echo This takes about 60-90 seconds.
echo.
docker compose up -d --build frontend
echo.
echo Done. Refresh http://localhost:8080 in Chrome.
pause
