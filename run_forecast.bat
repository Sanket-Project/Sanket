@echo off
title Prisma — Forecast Generation
cd /d C:\Users\admin\Desktop\Prisma
echo Installing dependencies...
pip install pyjwt requests --quiet
echo.
echo Running forecast generation (may take a few minutes for Chronos on CPU)...
python run_forecast.py
echo.
pause
