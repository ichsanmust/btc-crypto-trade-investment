# Alert Cycle hilang kalau Telegram gagal, dan stop baru dikabarkan setelah candle tutup

Status: Diperbaiki di branch `feat/perbaikan-audit` 2026-12-28, belum di `main`

Ditemukan saat audit 2026-12-28 ([`bug.md`](../../../bug.md), L1 dan L4).

- **Gejala:**
  - Pengiriman yang ditolak Telegram tetap dicatat terkirim, jadi sinyal masuk, keluar, dan zona waspada tidak pernah dikirim lagi. Diuji dengan pengiriman yang sengaja digagalkan.
  - Harga menyentuh stop lalu naik lagi: kartu masih menulis "berjalan" dengan R positif, dan alert keluar baru datang setelah candle harian tutup pukul 07.00 WIB.
- **Akar masalah:** Hanya pengingat 4-year low yang diperiksa hasil kirimnya. Pengecekan alert juga hanya jalan sekali per candle harian. R di web hanya melihat harga saat ini, sedangkan aturan stop memakai low atau high harian.
- **Perbaikan:**
  - [`service.py`](../../../bti/cycle/service.py): alert dicatat terkirim hanya setelah Telegram menerimanya, disimpan satu per satu, dan diperiksa setiap 5 menit. Kejadian yang lebih tua dari 3 hari ditandai tanpa dikirim.
  - Candle harian yang sedang berjalan ikut diperiksa ([`sizing.py`](../../../bti/cycle/sizing.py), `with_stop`). Alert keluar terkirim saat stop tersentuh, dengan kunci yang sama seperti saat candle tutup, jadi tidak dobel.
  - [`cycle-math.js`](../../../bti/web/static/cycle-math.js) dan kartu Cycle: R menjadi −1 dan tertulis "kena stop hari ini".
  - Hasil review (`9674239`): stop yang sudah tersentuh tetap diingat halaman setelah candle harian berganti, dan data siklus dimuat ulang segera. Stop yang terjadi saat saklar alert mati tidak dikirim ketika saklar dinyalakan.
- **Dampak:** Alert yang gagal datang terlambat, bukan hilang. Alert keluar karena stop bisa datang beberapa jam lebih awal dari sebelumnya.
- **Verifikasi:** Test: gagal lalu berhasil, satu gagal tidak mengulang yang lain, stop hari ini dikirim sekali dan tidak dikirim lagi setelah candle tutup, serta R di web. Pengiriman Telegram sungguhan belum dicoba.
- **Rollback:** `git revert` commit perbaikan ini, lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Tandai selesai hanya setelah pihak lain benar-benar menerima, untuk semua jenis pesan.
