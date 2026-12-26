# Spot: pasangan BUY pada SELL dan realized PNL jual beli pendek

Status: Selesai 2026-12-23, commit `f792e56..b6b166a`; merge `1c0a295`. Aktif di lokal sejak 2026-12-23; VPS sejak 2026-12-26

## Tujuan
Pemilik sering menjual BTC sebanyak yang baru dibeli di harga lebih rendah. Realized PNL memakai rata-rata semua pembelian, jadi hasilnya minus walaupun terhadap BUY yang dijual itu untung. Realized PNL tetap benar dan tidak berubah; yang ditambah adalah info hasil jual beli pendek.

## Perilaku
- Saat mencatat atau mengedit SELL, ada pilihan BUY mana yang dijual (boleh lebih dari satu, boleh kosong). Tidak ada pilihan otomatis.
- SELL tanpa pasangan tidak dihitung. Data lama tidak diisi; pemilik mengeditnya sendiri lewat form.
- Profit = rupiah diterima (setelah fee) - modal BUY pasangannya (nominal + fee), sebanding dengan BTC yang terpakai.
- Bila BTC yang dijual lebih banyak dari sisa BUY pasangannya, hanya bagian yang tertutup yang dihitung; sisanya ditampilkan sebagai "tanpa pasangan".
- Bila BUY pasangan lebih dari satu, yang terbaru dipakai dulu. Satu BUY boleh dijual bertahap oleh beberapa SELL sampai habis.
- Ditolak: pasangan yang tidak ada, bukan BUY, tercatat setelah SELL, atau sudah habis dipakai SELL lain. BUY yang masih dipasangkan tidak bisa dihapus.
- Tampilan: kartu "Realized PNL jual beli pendek" di ringkasan; kolom ID dan "Profit pasangan" di riwayat; info yang sama di penanda SELL pada chart; dua kolom di ujung CSV.

## Di luar cakupan
Realized PNL, avg buy, floating, dan total PNL tidak berubah. Angka baru tidak dijumlahkan ke total PNL.

## Pendekatan
1. **ID pasangan dipilih di SELL (dipilih pemilik):** sesuai cara berpikir pemilik, perlu satu kolom database.
2. Otomatis ke BUY terakhir (LIFO): tanpa input, tetapi hanya tebakan.
3. Otomatis ke BUY termurah: BUY murah yang lama bisa ikut terpakai dan profit terlihat terlalu besar.

Keputusan pelaksana: ID disimpan sebagai teks di kolom `pair_buy_ids` (nullable) pada `spot_transactions`, karena ledger selalu dibaca utuh.
