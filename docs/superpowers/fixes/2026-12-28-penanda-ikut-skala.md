# Penanda di chart tertinggal saat skala harga digeser

Status: Diperbaiki di branch `fix/penanda-ikut-skala`, menunggu merge

Ditemukan 2026-12-28 saat menguji [skala harga](2026-12-28-skala-harga-sentuh.md) dengan transaksi contoh.

- **Gejala:** Setelah skala harga digeser, candle berubah tetapi bulatan BUY dan kotak SELL di Spot tetap di posisi lama sampai chart digeser lagi. Gambar di Cycle memakai cara yang sama.
- **Akar masalah:** Penanda digambar di atas chart dan hanya dihitung ulang saat waktu atau crosshair berubah. Pustaka chart tidak memberi tahu saat skala harga berubah.
- **Perbaikan:** [`spot-chart.js`](../../../bti/web/static/spot-chart.js) dan [`cycle-overlay.js`](../../../bti/web/static/cycle-overlay.js) menghitung ulang posisi selama jari atau mouse menggeser, seperti di app bot.
- **Dampak:** Penanda, zona, dan kotak sinyal selalu menempel di harga yang benar.
- **Verifikasi:** Test di `tests/test_js.py`, dan sentuhan tiruan di Chromium pada 393x852, 800x1280, dan 1280x800 untuk Spot dan Cycle.
- **Rollback:** `git revert 314436a`, lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Uji chart memakai data contoh yang berisi transaksi, bukan database kosong.
