# Spot dan Cycle: bantu keputusan (usulan 1, 2, 3, 6)

Status: Selesai 2026-12-23 (`6b38011..24d345a`), di `main` (merge `c29866b`), aktif di lokal setelah app di-restart; VPS sejak 2026-12-26

## Tujuan
Pemilik menjual BUY tertentu saat naik dan menambah beli saat turun, tetapi app belum menunjukkan BUY mana yang masih terbuka, di hari siklus berapa ia membeli, dan berapa dana yang tersisa. Semua ini info; app tidak memasang order dan tidak menghalangi pencatatan.

## 1. BUY terbuka dan alert target
- Tabel BUY yang BTC-nya masih tersisa (setelah pasangan SELL): sisa BTC, impas jual, untung/rugi bersih, target.
- Impas jual = modal per BTC (nominal + fee) / (1 - persen fee jual). Persen fee jual dari SELL terakhir; tanpa SELL dipakai 0.42%.
- Untung/rugi bersih = sisa x harga live x (1 - fee jual) - modal sisa itu.
- Target opsional per BUY: harga rupiah, atau persen untung bersih yang diubah menjadi harga saat disimpan.
- Telegram sekali saat harga Indodax >= target (cek tiap 30 detik). Ditandai terkirim hanya kalau Telegram menerimanya. Mengganti target mengaktifkan alert lagi.
- SELL tanpa pasangan membuat sisa BUY terlihat terlalu besar: ditampilkan sebagai peringatan.

## 2. Info siklus di Spot
- Baris hari siklus DCL, zona waspada, dan fase di atas chart dan di form BUY; zona waspada digambar di chart; riwayat BUY menampilkan hari siklus.
- Hari siklus sebuah BUY memakai apa yang sudah diketahui saat itu (candle harian yang sudah tutup), bukan DCL yang baru ketahuan kemudian.

## 3. Rencana DCA dan sisa dana
- Rencana: total dana, tanggal mulai (WIB), dan level (harga, nominal).
- Sisa dana = total dana - (nominal + fee) BUY + nominal SELL sejak tanggal mulai.
- BUY boleh memilih satu level; level yang dipilih minimal satu BUY dianggap terisi. (Diubah 2026-12-28: terisi mulai 99% nominalnya, di bawah itu "terisi sebagian" dan sisanya tetap dihitung; lihat [`fixes/2026-12-28-validasi-transaksi-spot.md`](../fixes/2026-12-28-validasi-transaksi-spot.md).)
- Peringatan bila nominal level yang belum terisi melebihi sisa dana.
- Telegram sekali saat harga <= level yang belum terisi. Mengganti harga level mengaktifkan alert lagi.

## 6. 4-year low lewat Setting
- Isi tanggal; low diambil dari candle harian Binance. Bisa dihapus. Low bawaan di kode tidak bisa dihapus.
- Diterima bila tanggalnya di dalam atau sesudah awal jendela (bulan ke-45 sejak low terakhir) dan candle-nya sudah tutup.
- App menampilkan low terendah sejak jendela dimulai sebagai calon, tidak memasukkannya sendiri.
- Pengingat di halaman Cycle selama jendela berjalan; Telegram 30 dan 7 hari sebelum jendela berakhir (saklar alert Cycle).

## Umum
- Saklar `spot_alert_telegram` terpisah dari alert Cycle, awalnya mati. Alert hanya jalan selama app hidup.

## Pendekatan
Dipilih: cek harga di server tiap 30 detik memakai klien Indodax yang sama dengan halaman Spot. Ditolak: cek di browser (hanya jalan saat halaman terbuka) dan WebSocket Indodax (lebih rumit, tidak perlu untuk swing).
