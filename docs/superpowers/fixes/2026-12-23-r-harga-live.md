# R sinyal berjalan tidak mengikuti harga live

Status: Aktif di lokal sejak 2026-12-23 (commit `64e9624`); VPS sejak 2026-12-26

## Gejala dan bukti

Di halaman Cycle, keterangan sinyal long 12 Des 2026 menulis "sekarang −0.38R", padahal harga live 48,357 sudah di atas entry 47,625 (seharusnya sekitar +0.11R). Kotak "Sinyal" di kartu Posisi siklus menampilkan angka yang sama.

## Akar masalah

R sinyal berjalan dihitung server (`_signal` di `bti/cycle/signals.py`) dari close candle harian terakhir yang sudah tutup: 47,625 − 0.38 × 6,792 ≈ 45,044. Halaman menampilkannya apa adanya sebagai "sekarang", sedangkan harga live hanya dipakai untuk menggambar chart.

## Perbaikan

- `bti/web/static/cycle-math.js` (baru): `liveR` menghitung R sinyal berjalan dari harga live, paling rendah −1R (stop).
- `bti/web/static/cycle.js`: keterangan bulatan dan kotak "Sinyal" memakai `liveR`, diperbarui tiap 10 detik. Harga yang dipakai ikut ditulis di keterangan.
- Tanpa harga live (gagal ambil data, atau chart gagal dimuat), R kembali ke close harian terakhir, keterangannya menulis "di close harian terakhir", dan catatan di bawah chart tidak lagi mengaku live.

## Dampak

Hanya tampilan. Sinyal, statistik riwayat, dan alert Telegram tetap dihitung dari candle harian yang sudah tutup.

Batasan yang tidak berubah: bila harga menyentuh stop di tengah hari lalu naik lagi, sinyal masih tampil berjalan sampai candle harian itu tutup.

## Verifikasi

- `tests/test_cycle_live_r.py`: 8 kasus long, short, batas stop, tanpa harga live, dan sinyal selesai; gagal sebelum perbaikan, lolos sesudahnya. Butuh `node`; dilewati bila tidak terpasang.
- `.venv/bin/pytest`: 206 test lolos.
- Browser (server sementara di port 8012, database terpisah): R jadi +0.05R di harga 47,960, kembali ke −0.38R saat harga live diputus, dan pulih saat tersambung lagi. Isian kalkulator tidak kehilangan fokus.
- Review terpisah (opus): rumus benar; dua kasus harga basi yang ditemukan sudah diperbaiki.

## Rollback

`git revert 64e9624`, lalu muat ulang halaman. Tidak ada perubahan database.

## Pelajaran

Angka yang diberi label "sekarang" harus memakai sumber harga yang sama dengan harga live di layar, atau menyebut waktu datanya.
