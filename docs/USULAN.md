# Usulan fitur

Daftar ide yang belum dikerjakan. Saat mulai dikerjakan, buat spec di [`superpowers/specs/`](superpowers/specs/) dan pindahkan statusnya ke [`superpowers/README.md`](superpowers/README.md).

Saat ini tidak ada usulan yang menunggu. Dari daftar 2026-12-23, nomor 1, 2, 3, dan 6 sudah dikerjakan ([spec](superpowers/specs/2026-12-23-spot-bantu-keputusan.md)); nomor 4 dan 5 dilewati.

Tanpa fitur baru: pasang app di VPS supaya alert Telegram (Cycle, target jual, dan level DCA) jalan 24 jam.

## Dilewati

Keputusan pemilik repo 2026-12-24: tidak akan diterapkan di aplikasi ini, jadi jangan diusulkan lagi.

- **4. Pisahkan investasi dan swing.** Tiap BUY diberi label, hasilnya dihitung terpisah.
- **5. Swing dibanding hold.** Apakah jual lalu beli lagi menambah jumlah BTC dibanding ditahan.

## Ide yang sudah diuji

### Short di fase bull hanya saat zona waspada: tidak dipakai (2026-12-23)

Data harian 2017-08-17 sampai 2026-12-22, fee 0.1%, stop dan keluar sama dengan sinyal short di app kecuali disebut lain.

| Cara masuk, fase bull | Jumlah | Menang | Total | PF |
|---|---|---|---|---|
| Jebol low DCL, semua hari | 31 | 19% | -12.8R | 0.29 |
| Jebol low DCL di hari ke-40 atau lebih | 7 | 29% | -2.1R | 0.45 |
| Langsung short saat masuk zona (hari ke-40), stop 5% | 40 | 28% | -16.6R | 0.29 |
| Di zona, close di bawah low 10 hari, stop 5% | 12 | 8% | -8.0R | 0.11 |

- Diuji juga: hari mulai 45-70, stop 3-15%, TP 5-10%, batas 5-30 hari, dan filter SMA50/SMA200. Satu-satunya yang sedikit plus: 7 transaksi, +0.5R, dan minus tanpa 2 transaksi terbaiknya.
- Sebabnya: di bull, dari masuk zona sampai DCL berikutnya terkonfirmasi, harga naik di 26 dari 40 kejadian.
- Pembanding, fase bear: jebol DCL di hari ke-40 atau lebih 9 transaksi, PF 6.79; sebelum hari ke-40 24 transaksi, PF 2.79. Keduanya untung, jadi aturan sekarang tetap.

### Lewati long di jendela WCL (minggu 28-32) saat bull: belum cukup bukti (2026-12-23)

10 sinyal long bull di jendela itu semuanya rugi (-9.4R). Tetapi bila jendelanya digeser menjadi minggu 26-34 hasilnya impas (17 sinyal, PF 1.03), dan sesudah minggu ke-32 untung lagi (16 sinyal, PF 2.38). Bisa jadi kebetulan; cukup dipakai sebagai peringatan, belum sebagai aturan.

### SL long tidak sejajar low DCL: tidak dipakai (2026-12-24)

Pertanyaannya: low DCL sering kena wick tanpa ditutup di bawahnya, jadi apakah SL sebaiknya diberi jarak? Data harian 2017-08-17 sampai 2026-12-23, fee 0.1%, 102 sinyal long selesai. Aturan sekarang (stop di low DCL): 57 kena stop, menang 34%, PF 2.12, **+67.9R**. Tanpa 5 sinyal terbaik tinggal +10.1R.

Dari 57 stop itu, 28 masih ditutup di atas low DCL pada hari kena stop, tetapi hanya 9 yang tidak pernah ditutup di bawahnya sampai hari ke-40; 4 dari 9 berakhir di atas entry.

**1. Buffer di bawah low DCL** (risiko per sinyal tetap, jadi posisi mengecil):

| SL | Kena stop | Menang | PF | Total |
|---|---|---|---|---|
| Low DCL (sekarang) | 57 | 34% | 2.12 | +67.9R |
| Low - 0.5% | 57 | 34% | 1.93 | +56.1R |
| Low - 1% | 56 | 35% | 1.81 | +47.8R |
| Low - 2% | 52 | 35% | 1.64 | +36.3R |
| Low - 3% | 49 | 37% | 1.57 | +30.3R |
| Low - 5% | 38 | 41% | 1.61 | +27.4R |
| Keluar saat close di bawah low, SL darurat -5% | 49 | 37% | 1.60 | +26.5R |

- Buffer 0.25-1 ATR juga kalah (+54.8R sampai +36.7R).
- Dengan ukuran posisi selalu sama, hasilnya kurang lebih setara (+309% tanpa buffer, +236% sampai +330% dengan buffer), tanpa pola yang jelas.

**2. Masuk lagi satu kali setelah kena wick**, selama belum ada close harian di bawah low DCL, keluar tetap hari ke-40:

| Kapan masuk lagi | SL baru | Jumlah | Menang | Tambahan |
|---|---|---|---|---|
| Hari yang sama, close di atas low DCL | low DCL | 28 | 4 | -15.8R |
| Hari yang sama, close di atas low DCL | ujung wick | 28 | 7 | -5.2R |
| Besoknya masih close di atas low DCL | ujung wick | 20 | 6 | -3.6R |
| Close di atas rata-rata 10 hari | low DCL | 13 | 4 | +0.2R |
| Close di atas harga entry pertama | low DCL | 5 | 2 | +1.6R |

- Dua yang plus tidak cukup bukti: jumlahnya sedikit, dan minus tanpa satu transaksi terbaiknya.

**3. Tunggu pantulan dulu, baru tutup** (candle 1 jam setelah low DCL tersentuh). "Posisi sama" = ukuran posisi tidak diubah, rugi bisa lebih dari 1R; "risiko sama" = posisi dihitung dari SL darurat:

| SL darurat | Tutup saat mantul ke | Dapat pantulan | Kena SL darurat | Harga keluar dibanding low DCL | Posisi sama | Risiko sama |
|---|---|---|---|---|---|---|
| Low - 2% | low + 1% | 29 | 28 | -0.31% | +64.5R | +43.1R |
| Low - 3% | low + 1% | 33 | 24 | -0.51% | +63.1R | +36.3R |
| Low - 5% | low + 1% | 40 | 17 | -0.53% | +62.8R | +28.7R |
| Low - 5% | setengah jalan ke entry | 30 | 27 | +0.08% | +64.7R | +30.2R |
| Tidak ada | low + 1% | 48 | 0 (9 sampai hari ke-40) | -1.53% | +53.0R | - |

- Sering hemat sedikit, sesekali rugi jauh lebih dalam. Tanpa SL darurat, kasus terburuk keluar 22.5% di bawah low DCL.
- Diuji juga: SL darurat -10%, target lain (low sampai harga entry), dan keluar saat close harian di bawah low DCL. Tidak ada yang melewati +67.9R.

Keputusan pemilik repo: stop long tetap di low DCL, tanpa masuk lagi dan tanpa menunggu pantulan.
