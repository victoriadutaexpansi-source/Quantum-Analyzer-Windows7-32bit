# Quantum Analyzer QRMA 999 — Windows 7 32-bit

Paket ini telah disesuaikan untuk target Windows 7 32-bit (IA-32):
- Electron 22.3.27 (generasi terakhir Electron dengan dukungan Windows 7)
- electron-builder 24.13.3
- Target installer NSIS dan portable: ia32
- Vite 6 dan plugin React 4 agar toolchain dapat dibangun dengan Node.js 18

## Cara membuat EXE

Lakukan proses build di komputer Windows 10/11 atau lingkungan build modern, bukan netbook Windows 7:
1. Pasang Node.js 18.x (disarankan 18.20.x).
2. Ekstrak ZIP ini.
3. Buka Command Prompt pada folder `Qrma-Vdx-999-main`.
4. Jalankan `windows\build-windows.bat`.
5. Hasil akan berada di `windows\release\`.

Hasil yang diharapkan:
- `Quantum Analyzer QRMA 999 Setup 1.0.0.exe`
- `Quantum Analyzer QRMA 999 1.0.0.exe` (portable)

## Catatan kompatibilitas penting

Konfigurasi ini menargetkan Windows 7 32-bit, tetapi belum dapat dinyatakan lulus uji sebelum EXE dibangun dan dijalankan langsung pada netbook Windows 7 32-bit. Pastikan Windows 7 sudah SP1 dan memasang pembaruan platform/sertifikat yang diperlukan. Beberapa driver USB/Bluetooth tetap bergantung pada driver Windows 7 perangkat tersebut.

Jika build gagal, kirimkan seluruh teks error dari Command Prompt. Jangan mengganti Electron ke versi terbaru karena versi baru sudah menghentikan dukungan Windows 7.

Source code React, komponen, gambar organ, serta aset proyek tetap disertakan. Perubahan ini berfokus pada toolchain dan target paket desktop; kode/fungsi aplikasi tidak sengaja diubah.
