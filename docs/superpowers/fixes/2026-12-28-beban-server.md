# Database lambat bisa menahan seluruh aplikasi, dan halaman Spot mengirim data terlalu sering

Status: Diperbaiki di branch `feat/perbaikan-audit` 2026-12-28, belum di `main`

Ditemukan saat audit 2026-12-28 ([`bug.md`](../../../bug.md), L11 dan L12).

- **Gejala:** Halaman Spot memanggil empat API tiap 10 detik, sekitar 94 KB sebelum kompresi. Pembacaan database di beberapa fungsi `async` menahan semua permintaan lain.
- **Akar masalah:** Chart penuh dikirim ulang walaupun hanya candle terakhir yang berubah. Database dibaca langsung di event loop, dan koneksi MySQL tidak punya batas waktu.
- **Perbaikan:**
  - `GET /api/spot/live`: satu jawaban ringan. Chart penuh hanya dimuat saat dibuka, timeframe atau mata uang diganti, ada transaksi berubah, atau ada candle yang terlewat.
  - Pembacaan database dipindah ke thread, dan koneksi MySQL diberi batas waktu ([`db.py`](../../../bti/db.py)).
  - Perhitungan DCL cukup sekali per pembaruan ([`replay.py`](../../../bti/cycle/replay.py)).
- **Dampak:** Kecepatan dan ketahanan. Perubahan dari perangkat lain muncul paling lama 10 detik kemudian.
- **Verifikasi:** Di browser, satu putaran hanya memanggil `/api/spot/live`. Batas waktu MySQL belum dicoba dengan server MySQL yang sengaja dilambatkan.
- **Rollback:** `git revert` commit perbaikan ini, lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Pembaruan berkala hanya membawa yang berubah.
