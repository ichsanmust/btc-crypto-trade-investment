# Spec, plan, dan catatan bug fix

Folder ini menyimpan catatan kerja yang perlu bisa dilacak. Ringkasan semua perubahan ada di [`docs/CHANGELOG.md`](../CHANGELOG.md); folder ini menyimpan detailnya.

| Folder | Isi | Kapan dibuat |
|---|---|---|
| `specs/` | desain: apa yang dibuat dan kenapa | fitur besar, setelah desain disetujui di brainstorming |
| `plans/` | rencana pengerjaan: task demi task, dengan label tingkat dan model | setelah spec disetujui |
| `fixes/` | catatan bug: gejala, akar masalah, perbaikan, dampak, rollback | setiap bug yang memengaruhi perilaku aplikasi yang sedang jalan |

Mockup dari brainstorming (halaman HTML yang dipakai saat memilih tampilan) ada di `.superpowers/brainstorm/*/content/` di root repo.

## Alur kerja

**Fitur besar:** brainstorming → `specs/` → `plans/` → eksekusi → satu baris di changelog.

**Bug fix:** laporan atau temuan → cari akar masalah → `fixes/` → perbaikan dengan test → satu baris di changelog yang menautkan ke file `fixes/`.

Perubahan kecil yang bukan bug (misalnya mengubah teks atau dokumen) cukup satu baris di changelog, tanpa file di sini.

Semua dikerjakan di branch baru dan baru di-merge ke `main` setelah disetujui (lihat `CLAUDE.md`).

## Status

Setiap file punya baris `Status:` di bagian atas, dan tabel di bawah harus sama dengan baris itu.

Spec dan plan:

| Status | Arti |
|---|---|
| Draft | sedang ditulis atau belum disetujui |
| Disetujui | sudah disetujui, belum mulai dikerjakan |
| Sedang dikerjakan | eksekusi plan berjalan (sebut task terakhir yang selesai) |
| Selesai | semua task dikerjakan; sebut tanggal dan rentang commit |
| Dibatalkan | tidak jadi dikerjakan; sebut alasannya |

Bug fix:

| Status | Arti |
|---|---|
| Ditemukan | bug tercatat, akar masalah belum pasti |
| Diperbaiki | perbaikan sudah di `main`, belum aktif di aplikasi yang jalan |
| Aktif di lokal | aplikasi lokal sudah memakai perbaikan; sebut sejak kapan |
| Aktif di VPS | aplikasi VPS sudah memakai perbaikan; sebut sejak kapan |
| Dibatalkan | bukan bug, atau perbaikannya di-revert; sebut alasannya |

## Daftar spec dan plan

| Tanggal | Topik | Spec | Plan | Status | Commit |
|---|---|---|---|---|---|
| 2026-12-23 | Spot dan Cycle: BUY terbuka + alert target, info siklus, rencana DCA, input 4-year low | [specs/2026-12-23-spot-bantu-keputusan.md](specs/2026-12-23-spot-bantu-keputusan.md) | [plans/2026-12-23-spot-bantu-keputusan.md](plans/2026-12-23-spot-bantu-keputusan.md) | Selesai 2026-12-23, di `main` (merge `c29866b`), aktif di lokal setelah app di-restart; VPS sejak 2026-12-26 | `6b38011..24d345a` |
| 2026-12-23 | Spot: pasangan BUY pada SELL dan realized PNL jual beli pendek | [specs/2026-12-23-spot-pasangan-jual.md](specs/2026-12-23-spot-pasangan-jual.md) | [plans/2026-12-23-spot-pasangan-jual.md](plans/2026-12-23-spot-pasangan-jual.md) | Selesai 2026-12-23, aktif di lokal; VPS sejak 2026-12-26 | `f792e56..b6b166a` (merge `1c0a295`) |
| 2026-12-19 | Halaman Spot: pelacak BTC spot Indodax (avg buy, tanda beli/jual, PNL) | [specs/2026-12-19-spot-indodax.md](specs/2026-12-19-spot-indodax.md) | [plans/2026-12-19-spot-indodax.md](plans/2026-12-19-spot-indodax.md) | Selesai 2026-12-19, aktif di lokal; VPS sejak 2026-12-26 | `5636b71..df79d4c` (merge `c7af24a`) |

## Daftar bug fix

| Tanggal | Bug | Catatan | Status | Commit |
|---|---|---|---|---|
| 2026-12-28 | Penanda di chart tertinggal saat skala harga digeser | [fixes/2026-12-28-penanda-ikut-skala.md](fixes/2026-12-28-penanda-ikut-skala.md) | Diperbaiki di branch `fix/penanda-ikut-skala`, menunggu merge | `314436a` |
| 2026-12-28 | Skala harga di chart tidak bisa digeser dengan jari di HP dan tablet | [fixes/2026-12-28-skala-harga-sentuh.md](fixes/2026-12-28-skala-harga-sentuh.md) | Aktif di VPS sejak 2026-12-28 (perbaikan kedua), menunggu dicoba di perangkat pemilik | `8fb45c2`, `298b334` |
| 2026-12-28 | Browser masih memakai tampilan lama setelah deploy | [fixes/2026-12-28-file-web-lama-di-browser.md](fixes/2026-12-28-file-web-lama-di-browser.md) | Aktif di VPS sejak 2026-12-28 | `3b9019d` |
| 2026-12-28 | Alert Cycle hilang kalau Telegram gagal, dan stop baru dikabarkan setelah candle tutup | [fixes/2026-12-28-alert-cycle-terkirim.md](fixes/2026-12-28-alert-cycle-terkirim.md) | Aktif di VPS sejak 2026-12-28 | `9bd1795`, `a0a07e9`, `9674239` |
| 2026-12-28 | Total PNL salah tanpa harga, dan harga lama tampil seperti baru | [fixes/2026-12-28-harga-dan-pnl-jujur.md](fixes/2026-12-28-harga-dan-pnl-jujur.md) | Aktif di VPS sejak 2026-12-28 | `9bd1795`, `a0a07e9`, `9674239` |
| 2026-12-28 | Ukuran posisi di Telegram berbeda dengan di web | [fixes/2026-12-28-ukuran-posisi-sama.md](fixes/2026-12-28-ukuran-posisi-sama.md) | Aktif di VPS sejak 2026-12-28 | `9bd1795`, `a0a07e9`, `9674239` |
| 2026-12-28 | Transaksi Spot dengan tanggal, angka, atau isi yang salah diterima | [fixes/2026-12-28-validasi-transaksi-spot.md](fixes/2026-12-28-validasi-transaksi-spot.md) | Aktif di VPS sejak 2026-12-28 | `9bd1795`, `a0a07e9` |
| 2026-12-28 | 4-year low bisa diisi dengan tanggal yang bukan terendah | [fixes/2026-12-28-4-year-low-konfirmasi.md](fixes/2026-12-28-4-year-low-konfirmasi.md) | Aktif di VPS sejak 2026-12-28 | `9bd1795`, `a0a07e9` |
| 2026-12-28 | Database lambat bisa menahan aplikasi, dan halaman Spot mengirim data terlalu sering | [fixes/2026-12-28-beban-server.md](fixes/2026-12-28-beban-server.md) | Aktif di VPS sejak 2026-12-28 | `9bd1795`, `a0a07e9` |
| 2026-12-25 | Restore backup lama gagal, dan update VPS tetap lanjut saat backup gagal | [fixes/2026-12-25-restore-dan-update-aman.md](fixes/2026-12-25-restore-dan-update-aman.md) | Aktif di lokal sejak 2026-12-25; VPS sejak 2026-12-26 | `91b9799` |
| 2026-12-24 | Zona waspada di kartu Cycle dihitung dari candle terakhir di chart | [fixes/2026-12-24-zona-waspada-kartu-cycle.md](fixes/2026-12-24-zona-waspada-kartu-cycle.md) | Aktif di lokal sejak 2026-12-24; VPS sejak 2026-12-26 | `af46d7c` |
| 2026-12-23 | Nominal dan jumlah BTC di Spot dicatat sebelum fee | [fixes/2026-12-23-spot-setelah-fee.md](fixes/2026-12-23-spot-setelah-fee.md) | Aktif di lokal sejak 2026-12-23; VPS sejak 2026-12-26 | `acac159` |
| 2026-12-23 | R sinyal berjalan di halaman Cycle memakai close harian, bukan harga live | [fixes/2026-12-23-r-harga-live.md](fixes/2026-12-23-r-harga-live.md) | Aktif di lokal sejak 2026-12-23; VPS sejak 2026-12-26 | `64e9624` |
| 2026-12-19 | Hardening keamanan hasil audit (header, batas login per IP, .gitignore, dependensi, systemd) | [fixes/2026-12-19-security-hardening.md](fixes/2026-12-19-security-hardening.md) | Aktif di lokal sejak 2026-12-19; VPS sejak 2026-12-26 | `ea5771b` |
