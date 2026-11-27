@echo off
title Unified 3D AI Studio Pro
cd /d "%~dp0"
start "3D AI Backend" cmd /k ".\.venv\Scripts\activate.bat && uvicorn app:app --host 127.0.0.1 --port 8000"
start "3D AI Studio" cmd /k "npx vite --open"