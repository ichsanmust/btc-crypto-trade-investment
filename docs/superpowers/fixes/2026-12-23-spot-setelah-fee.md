# Nominal dan jumlah BTC di Spot dicatat sebelum fee

Status: Aktif di lokal sejak 2026-12-23; VPS sejak 2026-12-26 (commit `acac159`)

## Gejala dan bukti

Pemilik repo melihat kolom Nominal di riwayat Spot belum dikurangi fee. Dibandingkan dengan struk Indodax (satu BUY dan satu SELL):

- SELL: rupiah yang diterima = nominal di aplikasi − fee.
- BUY: BTC yang diterima lebih kecil dari yang tercatat di aplikasi, selisihnya sama dengan fee ÷ harga.

## Akar masalah

Form dan API menghitung nominal = harga × jumlah BTC tanpa memperhitungkan fee, untuk BUY dan SELL. Indodax memotong fee BUY dari BTC yang diterima dan fee SELL dari rupiah yang diterima. Akibatnya BTC yang dipegang tercatat terlalu besar, dan modal BUY menghitung fee di atas uang yang sebenarnya dibayar.

## Perbaikan

| | Jumlah BTC | Nominal | Uang |
|---|---|---|---|
| BUY | yang diterima | harga × BTC | dibayar = nominal + fee |
| SELL | yang dijual | harga × BTC − fee | diterima = nominal |

- `bti/spot/store.py`: tambah dan edit memakai aturan di atas.
- `bti/spot/calc.py`, `bti/web/spot_api.py` (CSV `net_idr`): fee SELL tidak dipotong lagi, karena nominalnya sudah bersih.
- `bti/web/static/spot.js`: form menghitung dengan aturan yang sama, dan petunjuknya mengikuti jenis transaksi.
- `scripts/import_spot_from_scanner.py`: data scanner (sebelum fee) dikonversi dulu, termasuk untuk pengecekan duplikat.
- Data lama: `database/update/2026-12-23_0652_nominal_spot_dikurangi_fee.sql` lalu `2026-12-23_0656_jumlah_btc_beli_setelah_fee.sql`. Kedua file dihapus 2026-12-24 karena aplikasi belum di VPS dan hasilnya sudah ada di backup penuh; isinya masih ada di riwayat git.

## Dampak

BTC dipegang, avg buy, floating PNL, dan realized PNL berubah sedikit. Kode dan data harus dipasang bersama: kode lama dengan data baru memotong fee SELL dua kali. Di VPS, hentikan aplikasi, jalankan `scripts/db.py apply`, lalu start; jangan mengimpor dari scanner sebelum itu.

## Verifikasi

- `.venv/bin/pytest`: 208 test lolos, termasuk contoh berbentuk struk Indodax.
- Kedua SQL diuji dulu dalam transaksi yang dibatalkan: hanya kolom yang dituju berubah, dan menjalankan ulang tidak mengubah apa pun.
- Setelah diterapkan di lokal: 19 transaksi sesuai aturan, saldo tidak pernah negatif, dan kedua transaksi pembanding cocok dengan struk.
- Saldo BTC di aplikasi cocok dengan saldo Indodax pemilik repo (selisih di bawah 0.001%, dari pembulatan).
- Form diuji di browser (server sementara, database terpisah).
- Review terpisah (opus): menemukan bahwa file 0652 bisa memotong BUY yang dicatat dengan aturan baru; sekarang dibatasi ke transaksi yang dicatat sebelum 2026-12-23 07:00 WIB.

## Rollback

Pulihkan tabel `spot_transactions` dari backup `data/backups/2026-12-23_0653_full.sql.gz` (sebelum kedua perubahan, hanya di Mac), lalu `git revert acac159` dan restart aplikasi. Transaksi yang dicatat sesudah backup perlu diisi ulang.

## Pelajaran

- Cocokkan arti setiap kolom uang dengan struk asli dari exchange sebelum menulis rumusnya.
- Pembagian `DECIMAL` di MySQL hanya menambah 4 desimal; jumlah BTC perlu `CAST` ke presisi lebih besar.
