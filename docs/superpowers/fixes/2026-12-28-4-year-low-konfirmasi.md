# 4-year low bisa diisi dengan tanggal yang bukan terendah

Status: Diperbaiki di branch `feat/perbaikan-audit` 2026-12-28, belum di `main`

Ditemukan saat audit 2026-12-28 ([`bug.md`](../../../bug.md), L9).

- **Gejala:** Tanggal dengan low 100 diterima, padahal low terendah di jendela itu 81. Fase berubah menjadi bull dan sinyal short baru berhenti.
- **Akar masalah:** `new_low` hanya memeriksa jendela waktunya, bukan apakah ada hari lain yang lebih rendah.
- **Perbaikan:** [`fouryear.py`](../../../bti/cycle/fouryear.py) menolak dengan menyebut tanggal yang lebih rendah; halaman Setting menawarkan "Tetap simpan".
- **Dampak:** Hanya pengisian baru. 4-year low yang sudah tersimpan tidak berubah.
- **Verifikasi:** Test fungsi dan API, serta dicoba di browser.
- **Rollback:** `git revert` commit perbaikan ini, lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Isian yang mengubah banyak hitungan perlu konfirmasi kalau terlihat janggal.
