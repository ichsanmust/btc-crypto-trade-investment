# Ukuran posisi di Telegram berbeda dengan di web

Status: Diperbaiki di branch `feat/perbaikan-audit` 2026-12-28, belum di `main`

Ditemukan saat audit 2026-12-28 ([`bug.md`](../../../bug.md), L5).

- **Gejala:** Untuk sinyal long yang sama, Telegram menulis 7% saldo dan web 14% saldo.
- **Akar masalah:** Telegram selalu memakai risiko 1%. Web memakai 2% untuk long, atau isian yang hanya tersimpan di browser, jadi tiap perangkat juga bisa berbeda.
- **Perbaikan:**
  - Saldo, risiko, dan pilihan layer disimpan di server ([`settings_store.py`](../../../bti/settings_store.py), [`cycle-prefs.js`](../../../bti/web/static/cycle-prefs.js)).
  - Aturan leverage, likuidasi, dan ukuran ada di [`sizing.py`](../../../bti/cycle/sizing.py), dipakai Telegram; web menerima leverage dan likuidasi dari server.
  - Hasil review (`9674239`): halaman hanya mengirim angka yang diubah dan mengambil setelan terbaru saat dibuka lagi, jadi perangkat yang dibiarkan terbuka tidak mengembalikan angka lama. Simpan yang gagal dikirim ulang.
- **Dampak:** Angka di alert Telegram berubah: bawaannya kini risiko 2% untuk long dan 1% untuk short. Pilihan yang sudah ada di browser pertama yang dibuka naik ke server sekali.
- **Verifikasi:** Test membandingkan hitungan Python dan JS untuk sinyal yang sama. Penyimpanan ke server dicoba di browser.
- **Rollback:** `git revert` commit perbaikan ini, lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Aturan uang ditulis di satu tempat.
