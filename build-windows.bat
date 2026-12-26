@echo off
setlocal
echo === Quantum Analyzer QRMA 999 - Windows 7 32-bit Build ===
node -e "const v=process.versions.node.split('.')[0]; if(Number(v)!==18){console.error('Gunakan Node.js 18.x. Versi saat ini: '+process.versions.node);process.exit(1)}"
if errorlevel 1 goto :fail

pushd "%~dp0.."
echo [1/4] Menginstal dependensi aplikasi...
call npm install
if errorlevel 1 goto :fail_root

echo [2/4] Membangun aplikasi web...
call npm run build
if errorlevel 1 goto :fail_root
popd

pushd "%~dp0"
echo [3/4] Menginstal Electron 22...
call npm install
if errorlevel 1 goto :fail_windows

echo [4/4] Membuat installer dan portable IA-32...
call npm run dist:win
if errorlevel 1 goto :fail_windows
popd

echo.
echo Selesai. Periksa folder windows\release\
pause
exit /b 0

:fail_root
popd
goto :fail
:fail_windows
popd
:fail
echo.
echo BUILD GAGAL. Simpan dan kirim seluruh pesan error di atas.
pause
exit /b 1
