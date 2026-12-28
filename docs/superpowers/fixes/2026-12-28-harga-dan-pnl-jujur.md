# Total PNL salah tanpa harga, dan harga lama tampil seperti baru

Status: Diperbaiki di branch `feat/perbaikan-audit` 2026-12-28, belum di `main`

Ditemukan saat audit 2026-12-28 ([`bug.md`](../../../bug.md), L2, L3, L7, dan L10).

- **Gejala:**
  - Tanpa harga Indodax, data contoh yang rugi Rp 5,300,000 tampil untung Rp 100,000.
  - Harga berumur 5 jam tampil sebagai "diperbarui" sekarang.
  - "Pakai harga live" di form memakai harga dari sebelum form dibuka.
  - Empat permintaan bersamaan menjadi empat panggilan ke Indodax.
- **Akar masalah:** Floating PNL yang kosong dihitung nol. Harga disimpan tanpa jam pengambilannya, dan halaman menulis jam browser. Pengambilan harga tidak punya kunci dan tidak mengingat kegagalan.
- **Perbaikan:**
  - [`calc.py`](../../../bti/spot/calc.py): Total PNL kosong selama masih memegang BTC dan harganya tidak ada.
  - [`indodax.py`](../../../bti/spot/indodax.py): jam pengambilan disimpan, satu panggilan untuk permintaan bersamaan, jeda 5 detik setelah gagal, koneksi dipakai ulang.
  - [`spot.js`](../../../bti/web/static/spot.js): jam harga ditampilkan, kuning setelah 90 detik. [`spot-form.js`](../../../bti/web/static/spot-form.js): tombol harga live meminta harga baru dan menulis jamnya.
  - Hasil review (`9674239`): saat Indodax lambat menjawab, halaman menunggu jawaban itu dan tidak membuangnya karena permintaan 10 detik berikutnya. Umur harga tetap berjalan sementara menunggu.
- **Dampak:** Angka di halaman Spot dan jumlah panggilan ke Indodax. Data transaksi tidak berubah.
- **Verifikasi:** Test untuk PNL tanpa harga, umur harga, permintaan bersamaan, dan jeda setelah gagal. Tombol harga live dicoba di browser dengan data contoh.
- **Rollback:** `git revert` commit perbaikan ini, lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Angka yang tidak diketahui ditulis kosong, bukan nol, dan setiap harga membawa jamnya sendiri.
