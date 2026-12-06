@echo off
cd /d "%~dp0"
echo Dang day ma nguon len GitHub (HoaTran186/Website_THI_LT_ONLINE)...
git push -u origin main
echo.
if errorlevel 1 (
    echo [LOI] Day len that bai. Vui long kiem tra lai ket noi mang hoac quyen GitHub!
) else (
    echo ==============================================
    echo [THANH CONG] Da day du an len GitHub thanh cong!
    echo Link: https://github.com/HoaTran186/Website_THI_LT_ONLINE
    echo ==============================================
)
pause
