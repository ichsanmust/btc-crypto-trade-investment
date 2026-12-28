# Skala harga di chart tidak bisa digeser dengan jari

Status: Diperbaiki di branch `fix/skala-harga-sentuh`, menunggu merge

Dilaporkan pemilik pada 2026-12-28 dari iPhone dan tablet.

- **Gejala:** Di Spot dan Cycle, jari yang digeser naik atau turun di skala harga (kanan chart) menggulir halaman, bukan memperbesar atau memperkecil skala. Terulang di browser dengan sentuhan tiruan: skala tetap, halaman bergulir.
- **Akar masalah:** `vertTouchDrag: false` dipasang di `a0a07e9` supaya layar HP tidak tertahan di chart ([`bug.md`](../../../bug.md), T1). Lightweight Charts 4.2.1 memakai opsi yang sama untuk skala harga, jadi geseran di sana ikut dilepas ke halaman. App bot tidak memakai opsi itu, jadi tidak terkena.
- **Perbaikan:** [`chart-base.js`](../../../bti/web/static/chart-base.js): saat jari menyentuh chart, opsi itu dinyalakan hanya kalau sentuhannya mulai di skala harga. Dipakai kedua chart.
- **Dampak:** Hanya layar sentuh. Geser naik atau turun di area candle tetap menggulir halaman. Ketuk dua kali di skala harga atau tombol Auto mengembalikan skala.
- **Verifikasi:** Test di `tests/test_js.py`, dan sentuhan tiruan di Chromium pada 393x852, 852x393, 800x1280, dan 1280x800 untuk Spot dan Cycle. Belum dicoba di Safari iPhone dan tablet asli.
- **Rollback:** `git revert 8fb45c2`, lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Opsi sentuh pustaka chart bisa berlaku juga untuk sumbu. Setelah mengubahnya, coba area candle dan kedua sumbu.
