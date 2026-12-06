@echo off
cd /d "%~dp0"
title HE THONG SAT HACH LY THUYET GPLX (600 CAU HOI)
echo =================================================================
echo   DANG KHOI CHAY HE THONG SAT HACH LY THUYET LAI XE ONLINE...
echo   Trung Tam GDNN Dao Tao va Sat Hach Lai Xe Song Tien
echo =================================================================
echo.

node -v >nul 2>&1
if errorlevel 1 (
    echo [LOI] May tinh cua ban chua cai dat Node.js hoac chua cau hinh PATH!
    echo Vui long cai dat Node.js tu https://nodejs.org/ truoc khi chay.
    echo.
    pause
    exit /b 1
)

node run.js
pause
