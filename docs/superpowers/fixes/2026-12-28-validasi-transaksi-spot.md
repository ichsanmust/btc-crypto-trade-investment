# Transaksi Spot dengan tanggal, angka, atau isi yang salah diterima

Status: Diperbaiki di branch `feat/perbaikan-audit` 2026-12-28, belum di `main`

Ditemukan saat audit 2026-12-28 ([`bug.md`](../../../bug.md), L6, L8, dan L13).

- **Gejala:**
  - Transaksi tahun 2099 dan 1000 diterima; harga `1e30` dan `1e999` menghasilkan error 500.
  - Transaksi yang sama persis tersimpan dua kali tanpa peringatan.
  - Level Rp 10,000,000 yang baru dibeli Rp 100,000 dianggap penuh dan alert-nya berhenti.
  - Catatan berawalan `=` masuk ke CSV sebagai rumus.
- **Akar masalah:** Tidak ada batas angka dan tanggal di API. Pemeriksaan saldo dan penyimpanan tidak dikunci. Satu BUY dianggap memenuhi level, sesuai spec 2026-12-23.
- **Perbaikan:**
  - [`spot_api.py`](../../../bti/web/spot_api.py): waktu dari 2010 sampai sekarang, batas angka, teks CSV diberi tanda petik bila bisa dibaca sebagai rumus. [`app.py`](../../../bti/web/app.py): pesan kesalahan isian berbahasa Indonesia.
  - [`store.py`](../../../bti/spot/store.py): satu perubahan buku transaksi pada satu waktu, dan transaksi kembar ditolak sampai dikonfirmasi.
  - [`plan.py`](../../../bti/spot/plan.py): level terisi mulai 99% nominalnya. Di bawah itu "terisi sebagian", sisanya tetap dihitung sebagai kebutuhan dana.
- **Dampak:** Aturan level di spec 2026-12-23 berubah: level lama yang baru terisi sebagian kembali terbuka dan bisa mengirim alert satu kali. Transaksi yang sudah tersimpan tidak diubah.
- **Verifikasi:** Test batas angka, transaksi kembar, delapan penjualan bersamaan (hanya satu lolos), level sebagian, dan CSV. Konfirmasi transaksi kembar dicoba di browser.
- **Rollback:** `git revert` commit perbaikan ini, lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Batas isian dipasang di API, bukan hanya di form.
