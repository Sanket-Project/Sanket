@echo off
title Prisma — Bulk Sales Ingest
cd /d C:\Users\admin\Desktop\Prisma
echo Installing psycopg2-binary...
pip install psycopg2-binary --quiet
echo.
echo Running ingestion script...
python ingest_sales.py
echo.
pause
