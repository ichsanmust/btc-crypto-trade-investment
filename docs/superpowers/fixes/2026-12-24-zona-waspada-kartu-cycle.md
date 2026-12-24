# Zona waspada di kartu Cycle dihitung dari candle terakhir di chart

Status: Selesai di branch `feat/cycle-ringkas`, menunggu merge (commit `af46d7c`)

## Gejala dan bukti

Ditemukan saat membaca kode untuk kalimat kesimpulan di halaman Cycle; belum pernah dilaporkan terlihat di aplikasi. Kotak Sinyal bisa salah menampilkan zona waspada:

- Zona jendela WCL tidak muncul kalau kartu digambar sebelum candle chart selesai dimuat, sampai penyegaran berikutnya (5 menit).
- Di timeframe W, zona yang sudah berakhir beberapa hari lalu masih ditulis berjalan sampai minggu itu selesai.

## Akar masalah

`renderCard` di `cycle.js` membandingkan akhir zona dengan waktu candle terakhir di chart. Sebelum candle dimuat nilainya `undefined`, jadi perbandingannya selalu salah. Candle mingguan dimulai hari Senin, jadi zona yang berakhir sesudah Senin selalu dianggap masih berjalan.

## Perbaikan

- `bti/web/static/cycle-math.js`: fungsi baru `activeZone(zones, now)`, mulai ≤ sekarang ≤ akhir (atau belum berakhir). Aturan jendela WCL sama dengan halaman Spot (`service.moments`).
- `bti/web/static/cycle.js`: kartu memakai fungsi itu dengan waktu sekarang.

## Dampak

Hanya teks zona waspada di kartu Cycle. Arsir zona di chart, sinyal, alert Telegram, dan halaman Spot tidak memakai hitungan ini.

## Verifikasi

- `tests/test_cycle_live_r.py::test_active_zone`: sebelum, selama, dan sesudah zona, serta zona yang belum berakhir.
- Saat dicek dengan data asli 2026-12-24 (hari ke-19) tidak ada zona yang berjalan, jadi tampilan saat zona aktif hanya diuji lewat test.

## Rollback

`git revert 75b6399 af46d7c`, lalu muat ulang halaman (kalimat kesimpulan di `75b6399` memakai fungsi ini).

## Pelajaran

Status "sedang berjalan" dihitung dari jam, bukan dari data yang kebetulan sudah tergambar di chart.
