# Skala harga di chart tidak bisa digeser dengan jari

Status: Aktif di VPS sejak 2026-12-28

Dilaporkan pemilik pada 2026-12-28 dari iPhone dan tablet.

- **Gejala:** Di Spot dan Cycle, jari yang digeser naik atau turun di skala harga (kanan chart) menggulir halaman, bukan memperbesar atau memperkecil skala. Terulang di browser dengan sentuhan tiruan: skala tetap, halaman bergulir.
- **Akar masalah:** `vertTouchDrag: false` dipasang di `a0a07e9` supaya layar HP tidak tertahan di chart ([`bug.md`](../../../bug.md), T1). Lightweight Charts 4.2.1 memakai opsi yang sama untuk skala harga, jadi geseran di sana ikut dilepas ke halaman. App bot tidak memakai opsi itu, jadi tidak terkena.
- **Perbaikan pertama (`8fb45c2`):** [`chart-base.js`](../../../bti/web/static/chart-base.js): saat jari menyentuh chart, opsi itu dinyalakan hanya kalau sentuhannya mulai di skala harga. Dipakai kedua chart.
- **Perbaikan kedua (`298b334`):** Pemilik melaporkan perbaikan pertama belum terasa, juga setelah data situs dihapus. Penyebabnya ternyata [file lama di browser](2026-12-28-file-web-lama-di-browser.md), jadi perbaikan pertama kemungkinan sudah benar tetapi belum sampai ke perangkat. Atas usul pemilik, sentuhan chart dibuat sama dengan app bot, yaitu bawaan pustaka tanpa `vertTouchDrag: false` dan tanpa kode sentuh sendiri.
- **Dampak:** Hanya layar sentuh. Geser naik atau turun di area candle sekarang menahan halaman, seperti di app bot; menggulir halaman dilakukan dari luar chart. Ini membatalkan perbaikan T1. Ketuk dua kali di skala harga atau tombol Auto mengembalikan skala.
- **Verifikasi:** Test di `tests/test_js.py`, dan sentuhan tiruan di Chromium pada 393x852, 852x393, 800x1280, dan 1280x800 untuk Spot dan Cycle. Pemilik memastikan skala harga bisa digeser di perangkatnya setelah file `chart-base.js` dimuat ulang (2026-12-28).
- **Rollback:** `git revert 298b334` (kembali ke perbaikan pertama), lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Opsi sentuh pustaka chart bisa berlaku juga untuk sumbu. Setelah mengubahnya, coba area candle dan kedua sumbu.
