# Usulan fitur

Daftar ide yang belum dikerjakan, urut dari yang paling berguna. Saat mulai dikerjakan, buat spec di [`superpowers/specs/`](superpowers/specs/) dan pindahkan statusnya ke [`superpowers/README.md`](superpowers/README.md).

Dicatat 2026-12-23:

1. **Daftar BUY terbuka dan alert target (Spot).** Tiap BUY menampilkan sisa BTC, untung/rugi, harga impas setelah fee, dan target jual; Telegram memberi tahu saat target tersentuh.
2. **Info siklus di Spot.** Form BUY dan chart Spot menampilkan hari siklus DCL, zona waspada, dan fase 4 tahunan.
3. **Rencana DCA dan sisa dana.** Isi total dana dan level beli; app menampilkan yang sudah terpakai dan yang tersisa. App belum mencatat kas.
4. **Pisahkan investasi dan swing.** Tiap BUY diberi label, hasilnya dihitung terpisah.
5. **Swing dibanding hold.** Apakah jual lalu beli lagi menambah jumlah BTC dibanding ditahan.
6. **Input 4-year low lewat Setting**, dengan pengingat. Batas waktu: sebelum 2027-02-21 (akhir jendela, bulan ke-51). Setelah itu fase menjadi "belum diketahui" dan sinyal short baru berhenti sampai low baru dimasukkan ke `FOUR_YEAR_LOWS`.

Tanpa fitur baru: pasang app di VPS supaya alert Telegram jalan 24 jam (nomor 1 juga bergantung pada ini).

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
