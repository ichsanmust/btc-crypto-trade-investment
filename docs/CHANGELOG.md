# Changelog

Ringkasan semua perubahan aplikasi, terbaru di atas. Satu baris per perubahan; detail ada di file yang ditautkan.

- **Bug fix**: detail lengkap (gejala, akar masalah, perbaikan, dampak, rollback) di [`docs/superpowers/fixes/`](superpowers/fixes/).
- **Fitur besar**: desain dan rencananya di [`docs/superpowers/specs/`](superpowers/specs/) dan [`plans/`](superpowers/plans/).
- Status semuanya ada di [`docs/superpowers/README.md`](superpowers/README.md).

## Cara menulis entri

Setiap tanggal punya kelompok **Perbaikan bug**, **Fitur**, dan **Dokumen** (yang kosong tidak ditulis). Format satu baris:

```
- `<hash>` <apa yang berubah, dari sisi perilaku aplikasi>. Detail: <link>. Deploy: <belum | lokal sejak ... | VPS sejak ...>
```

- Kolom Deploy hanya untuk perubahan kode, dan diperbarui saat perubahan aktif di lokal atau VPS.
- Rollback perubahan apa pun: `git revert <hash>`, lalu restart aplikasi.

Mencari kapan suatu file berubah:

```bash
git log --oneline -- bti/cycle/detect.py
```

---

## 2027-01-01

### Fitur
- `3469b1f` Alamat Binance dan Indodax bisa diganti di Setting → Telegram dan data kalau domainnya diblokir, langsung berlaku tanpa restart. Panduan deploy dan README menyebutnya. Deploy: VPS sejak 2027-01-01 12:06

## 2026-12-28

### Perbaikan bug
- `314436a` Penanda dan gambar di chart Spot dan Cycle ikut bergerak saat skala harga digeser. Detail: [`fixes/2026-12-28-penanda-ikut-skala.md`](superpowers/fixes/2026-12-28-penanda-ikut-skala.md). Deploy: VPS sejak 2026-12-28
- `298b334` Sentuhan di chart Spot dan Cycle sama dengan app bot: skala harga bisa digeser dengan jari, dan geser naik atau turun di area candle menahan halaman. Detail: [`fixes/2026-12-28-skala-harga-sentuh.md`](superpowers/fixes/2026-12-28-skala-harga-sentuh.md). Deploy: VPS sejak 2026-12-28
- `3b9019d` Browser selalu mengecek versi baru halaman dan skrip, jadi perubahan tampilan langsung terpakai setelah deploy. Detail: [`fixes/2026-12-28-file-web-lama-di-browser.md`](superpowers/fixes/2026-12-28-file-web-lama-di-browser.md). Deploy: VPS sejak 2026-12-28
- `8fb45c2` Skala harga di chart Spot dan Cycle bisa digeser dengan jari di HP dan tablet untuk memperbesar atau memperkecil. Detail: [`fixes/2026-12-28-skala-harga-sentuh.md`](superpowers/fixes/2026-12-28-skala-harga-sentuh.md). Deploy: VPS sejak 2026-12-28
- `9bd1795` Alert Cycle yang gagal terkirim dicoba lagi, dan stop yang tersentuh langsung dikabarkan tanpa menunggu candle harian tutup. Detail: [`fixes/2026-12-28-alert-cycle-terkirim.md`](superpowers/fixes/2026-12-28-alert-cycle-terkirim.md). Deploy: VPS sejak 2026-12-28
- `9bd1795` Total PNL kosong saat harga tidak ada, dan harga di Spot membawa jam pengambilannya. Detail: [`fixes/2026-12-28-harga-dan-pnl-jujur.md`](superpowers/fixes/2026-12-28-harga-dan-pnl-jujur.md). Deploy: VPS sejak 2026-12-28
- `9bd1795` Ukuran posisi di Telegram sama dengan di web, dan saldo serta risiko tersimpan di server. Detail: [`fixes/2026-12-28-ukuran-posisi-sama.md`](superpowers/fixes/2026-12-28-ukuran-posisi-sama.md). Deploy: VPS sejak 2026-12-28
- `9bd1795` Transaksi Spot dengan tanggal atau angka yang tidak masuk akal ditolak, transaksi kembar minta konfirmasi, dan level DCA mengenal "terisi sebagian". Detail: [`fixes/2026-12-28-validasi-transaksi-spot.md`](superpowers/fixes/2026-12-28-validasi-transaksi-spot.md). Deploy: VPS sejak 2026-12-28
- `9bd1795` 4-year low yang bukan hari terendah minta konfirmasi. Detail: [`fixes/2026-12-28-4-year-low-konfirmasi.md`](superpowers/fixes/2026-12-28-4-year-low-konfirmasi.md). Deploy: VPS sejak 2026-12-28
- `9bd1795` Halaman Spot memakai satu pembaruan ringan, dan database yang lambat tidak menahan permintaan lain. Detail: [`fixes/2026-12-28-beban-server.md`](superpowers/fixes/2026-12-28-beban-server.md). Deploy: VPS sejak 2026-12-28
- `a0a07e9` Tampilan: gulir di atas chart HP, form tidak hilang tanpa sengaja, fokus keyboard terjaga, gambar chart tidak menutupi sumbu harga, minus ditulis `−Rp`, tab Spot satu baris di HP, dan bulan berbahasa Indonesia. Detail: [`bug.md`](../bug.md) bagian B. Deploy: VPS sejak 2026-12-28
- `9674239` Temuan review sebelum merge: jawaban harga yang lambat tidak dibuang, perangkat yang lama terbuka tidak menimpa saldo dan risiko, dan stop tetap terlihat setelah candle harian berganti. Detail: tiga catatan alert, harga, dan ukuran posisi di atas. Deploy: VPS sejak 2026-12-28

### Fitur
- `9bd1795` Telegram memberi tahu kalau data Binance atau Indodax tidak masuk selama 3 jam, dan saat masuk lagi. Deploy: VPS sejak 2026-12-28
- `a0a07e9` Halaman Setting menampilkan 20 alert terakhir (terkirim atau gagal, dengan alasannya) dan kapan data terakhir masuk. Token dan chat id menjadi satu baris dengan Ubah dan Hapus. Deploy: VPS sejak 2026-12-28
- `a0a07e9` Halaman Spot punya baris "Perlu dilihat" di atas, form lebih pendek, dan riwayat lima baris dulu di HP. Pilihan layer chart Cycle sama di semua perangkat. Deploy: VPS sejak 2026-12-28

### Dokumen

- Test dijalankan otomatis di GitHub setiap push, termasuk test perilaku JS. Detail: [`test.yml`](../.github/workflows/test.yml).
- Temuan audit logika, tampilan, dan pola kode, beserta usulan peningkatan, dicatat dan diurutkan menurut prioritas. Detail: [`bug.md`](../bug.md).
- Aturan kerja: sebelum deploy, pemilik ditanya dulu mau memakai Prompt 2 sendiri atau Claude yang deploy, dan membaca data di VPS juga selalu ditanya dulu. Detail: [`CLAUDE.md`](../CLAUDE.md).

## 2026-12-26

### Perbaikan bug
- `06feb09` Chart Cycle kadang terbuka terlalu dekat (hanya sekitar sebulan) karena data live datang sebelum rentang awal terpasang. Sekarang selalu terbuka sekitar 400 candle terakhir. Deploy: lokal sejak 2026-12-26; VPS sejak 2026-12-26

### Fitur
- `98d4055` Setiap pesan Telegram diawali judul **BTC Crypto Trade and Investment**, karena bot Telegram dipakai bersama BTC AI Bot. Judul target jual menjadi "Target jual BUY #12 tersentuh". Hitungan dan waktu kirim tidak berubah. Deploy: lokal sejak 2026-12-26; VPS sejak 2026-12-26
- `06feb09` Tampilan disamakan dengan BTC AI Bot: hitam dengan aksen oranye, ikon ₿ oranye, menu bawah berikon di HP, tombol lebih kecil dengan area ketuk tetap 44px. Halaman Cycle menaruh chart tepat di bawah posisi siklus; kalkulator dan riwayat sinyal jadi kartu sendiri. Di Spot, tabel muat di tablet tanpa digeser, baris di HP lebih ringkas (lima BUY teratas dan yang targetnya tersentuh, sisanya lewat tombol), Edit dan Hapus level rencana pindah ke menu titik tiga. Hitungan dan data tidak berubah. Deploy: lokal sejak 2026-12-26; VPS sejak 2026-12-26
- `06feb09` Warna penanda chart: BUY lingkaran putih, SELL kotak ungu, harga rata-rata garis putus putih, DCL putih, WCL ungu, 4-year biru muda, DCL 60 hari abu, zona waspada kuning, sinyal berjalan putih. Hijau dan merah tetap untung dan rugi. Deploy: lokal sejak 2026-12-26; VPS sejak 2026-12-26

### Dokumen

- Aplikasi aktif di VPS sejak 2026-12-26 (commit `17991a0`), dengan data pindahan dari lokal. Data di VPS sekarang yang utama, jadi perubahan database wajib lewat `database/update/`.
- Panduan VPS: alamat aplikasi menjadi `btc-trade-investment.<IP_VPS>.sslip.io`, berdampingan dengan Cashflow di alamat utama dan BTC AI Bot di `btc-ai-bot.<IP_VPS>.sslip.io`. Detail: [`deploy-vps-existing.md`](deploy-vps-existing.md)

## 2026-12-25

### Perbaikan bug

- `91b9799` Perintah baru `scripts/db.py restore` memulihkan backup lama dengan aman (isi sekarang disimpan dulu), dan blok update di panduan VPS berhenti bila backup gagal. Detail: [catatan](superpowers/fixes/2026-12-25-restore-dan-update-aman.md). Deploy: lokal sejak 2026-12-25; VPS sejak 2026-12-26

### Fitur
- `75e2efa` Halaman Setting: setiap isian dan saklar punya ikon **i** berisi penjelasan isian itu, sama seperti di BTC AI Bot. Arahkan mouse untuk melihat, klik atau ketuk untuk menahannya terbuka. Deploy: lokal sejak 2026-12-25; VPS sejak 2026-12-26
- `1776050` Pesan Telegram Spot, Cycle, dan tes koneksi lebih rapi: judul dan angka penting tebal, satu info per baris, nama bulan bahasa Indonesia, catatan penutup lebih pendek. Hitungan dan waktu kirim tidak berubah. Deploy: lokal sejak 2026-12-25; VPS sejak 2026-12-26
- `2a285f6` Chart Spot: bulatan BUY yang sudah dipasangkan dengan SELL berwarna setengah biru setengah kuning, dan seperempat kuning kalau baru dijual sebagian. Keterangan bulatan menulis "Sudah dijual semua" atau "Dijual sebagian" dengan sisa BTC-nya. Deploy: lokal sejak 2026-12-25; VPS sejak 2026-12-26
- `6bda6b4` Halaman Setting: chat id Telegram tidak lagi ditampilkan atau dikirim ke browser, hanya info tersimpan. Kolom kosong berarti tidak diubah; menghapus lewat saklar "Hapus chat id tersimpan", sama seperti token. Deploy: lokal sejak 2026-12-25; VPS sejak 2026-12-26

### Dokumen
- Panduan VPS: perintah `set-password` dan cek tabel sekarang masuk ke folder app dulu, jadi tidak gagal bila dijalankan dari folder lain. Detail: [`deploy-vps.md`](deploy-vps.md) dan [`deploy-vps-existing.md`](deploy-vps-existing.md).
- Panduan VPS: peta tiga app (BTC AI Bot, BTC Crypto Trade and Investment, Cashflow) dengan aturan saling melindungi dan cek kesehatan semua app sebelum dan sesudah deploy, update, dan rollback. Rollback tidak lagi mengembalikan backup Caddyfile lama, karena blok app lain bisa ikut hilang. Detail: [`deploy-vps-existing.md`](deploy-vps-existing.md)
- Panduan VPS dan lokal: port btc-ai-bot dibetulkan dari 8000 menjadi 8001, sama di Mac dan VPS. Pengecekan bot lama sekarang membaca port dari service-nya. Detail: [`deploy-vps-existing.md`](deploy-vps-existing.md)

## 2026-12-24

### Perbaikan bug
- `af46d7c` Halaman Cycle: tulisan zona waspada di kotak Sinyal dihitung dari waktu sekarang. Sebelumnya jendela WCL bisa tidak muncul saat halaman baru dibuka, dan di timeframe W zona yang sudah berakhir masih ditulis berjalan. Detail: [fixes](superpowers/fixes/2026-12-24-zona-waspada-kartu-cycle.md). Deploy: lokal sejak 2026-12-24; VPS sejak 2026-12-26

### Fitur
- `d9a5852` Chart Spot dan Cycle: teks tombol Auto fit menjadi **Auto**; fungsinya sama. Deploy: lokal sejak 2026-12-24; VPS sejak 2026-12-26
- `d979433` Semua popup di halaman Spot: tombol Tutup menjadi ikon ✕. Deploy: lokal sejak 2026-12-24; VPS sejak 2026-12-26
- `75b6399` Halaman Cycle lebih ringkas, tanpa mengubah sinyal dan hitungan: satu kalimat kesimpulan di atas kotak; isi chart dipilih lewat Ringkas (DCL, sinyal long/short, zona waspada), Lengkap (semua kecuali DCL 60 hari), atau Atur sendiri; kalkulator posisi terlipat kalau tidak ada sinyal dan terbuka otomatis saat ada; "Cara baca" dan "Aturan" menjadi satu **Panduan** yang tertutup. Pilihan layer yang sudah tersimpan tetap berlaku sebagai Atur sendiri. Deploy: lokal sejak 2026-12-24; VPS sejak 2026-12-26
- `a75e655` Halaman Spot lebih ringkas, tanpa mengubah hitungan: ringkasan menampilkan 4 angka utama dan sisanya di "Rincian"; BUY terbuka, Rencana DCA, dan Simulasi DCA menjadi tab, dengan tanda di tab kalau ada target atau level tersentuh atau dana kurang; tombol Catat transaksi pindah ke atas; timeframe 1m, 15m, 30m, dan 3D ada di "Lainnya"; Edit dan Hapus di riwayat ada di menu "⋯". Deploy: lokal sejak 2026-12-24; VPS sejak 2026-12-26

### Dokumen
- [`USULAN.md`](USULAN.md): usulan nomor 4 (pisahkan investasi dan swing) dan 5 (swing dibanding hold) dilewati, tidak akan diterapkan di aplikasi ini.
- Lima file `database/update/` tanggal 23 Des dihapus: sudah dijalankan di lokal, dan pemasangan pertama di VPS memakai backup penuh. File update baru wajib dibuat setelah aplikasi ada di VPS. Aturan: [`CLAUDE.md`](../CLAUDE.md), [`database/README.md`](../database/README.md).
- [`USULAN.md`](USULAN.md): hasil uji tiga ide SL long Cycle karena low DCL sering kena wick (buffer di bawah low, masuk lagi, tunggu pantulan). Tidak ada yang mengalahkan aturan sekarang, jadi stop tetap di low DCL.

## 2026-12-23

### Fitur
- `15a98a0` Kolom tanggal (dana rencana DCA, 4-year low, waktu transaksi Spot): kalender terbuka saat kolom diklik di mana saja, dan ikon kalendernya sekarang terlihat di latar gelap. Deploy: lokal sejak 2026-12-23; VPS sejak 2026-12-26
- `a3d9ddf`, `24d345a` 4-year low baru bisa dimasukkan (dan dihapus) lewat halaman Setting: cukup tanggalnya, harga low diambil dari candle harian Binance. Halaman Cycle menampilkan pengingat selama jendela 4-year berjalan, dan Telegram mengingatkan 30 dan 7 hari sebelum jendela berakhir (memakai saklar alert Cycle). Setelah low baru disimpan, fase menjadi bull dan sinyal short baru berhenti. Detail: [spec](superpowers/specs/2026-12-23-spot-bantu-keputusan.md). Deploy: lokal 2026-12-23 (aktif setelah app di-restart); VPS sejak 2026-12-26
- `ad5d809`, `24d345a` Halaman Spot: bagian **Rencana DCA** berisi total dana, sisa dana sejak tanggal mulai, dan level beli (harga dan nominal). BUY bisa menandai level yang diisinya (opsional), ada peringatan kalau sisa dana kurang untuk level yang belum terisi, dan Telegram memberi tahu sekali saat harga menyentuh level. Tabel baru `spot_plan_levels` dan kolom `plan_level_id` (migrasi `0006`). Detail: [spec](superpowers/specs/2026-12-23-spot-bantu-keputusan.md). Deploy: lokal 2026-12-23 (aktif setelah app di-restart); VPS sejak 2026-12-26
- `9bdfdad`, `24d345a` Halaman Spot menampilkan posisi siklus BTC: hari sejak DCL, zona waspada, dan fase, di atas chart dan di form BUY; zona waspada digambar di chart, dan riwayat BUY menampilkan hari siklus saat membeli (hanya dari data yang sudah diketahui waktu itu). Info saja. Detail: [spec](superpowers/specs/2026-12-23-spot-bantu-keputusan.md). Deploy: lokal 2026-12-23 (aktif setelah app di-restart); VPS sejak 2026-12-26
- `6b38011..08e663a`, `24d345a` Halaman Spot: tabel **BUY terbuka** berisi sisa BTC, harga impas setelah fee, untung/rugi bersih, dan target jual opsional (harga atau persen). Saklar baru di Setting mengirim Telegram sekali saat target tersentuh, dicek tiap 30 detik selama aplikasi hidup. Kolom baru `target_idr` dan `target_hit_ts` (migrasi `0005`). Detail: [spec](superpowers/specs/2026-12-23-spot-bantu-keputusan.md). Deploy: lokal 2026-12-23 (aktif setelah app di-restart); VPS sejak 2026-12-26
- `ff55e07` Ringkasan Spot punya kartu **Total buy** (uang yang dibayar, termasuk fee) dan **Total sell** (rupiah yang diterima, setelah fee) beserta jumlah transaksinya. Delapan kartu tersusun 4 kolom di desktop dan 2 kolom di HP. Deploy: lokal sejak 2026-12-23; VPS sejak 2026-12-26
- `f792e56..b6b166a` Halaman Spot: SELL bisa dipasangkan (opsional) dengan BUY yang dijual lewat form, dan profit terhadap BUY itu tampil di kartu baru **Realized PNL jual beli pendek**, kolom "Profit pasangan" di riwayat, penanda SELL di chart, dan Export CSV. Riwayat sekarang menampilkan ID transaksi. SELL tanpa pasangan tidak dihitung; Realized PNL, avg buy, dan Total PNL tidak berubah. Kolom baru `pair_buy_ids` (migrasi `0004`). Detail: [spec](superpowers/specs/2026-12-23-spot-pasangan-jual.md). Deploy: lokal sejak 2026-12-23; VPS sejak 2026-12-26
- `6049445` Label LONG/SHORT di chart Cycle diganti bulatan di titik entry seperti di halaman Spot (hijau = untung, merah = rugi, biru = masih berjalan), supaya candle tidak tertutup. Keterangan muncul saat hover dan tetap terbuka saat diklik; tanggal keluar hari ke-40 pindah dari chart ke keterangan itu. Perhitungan sinyal tidak berubah. Deploy: lokal sejak 2026-12-23; VPS sejak 2026-12-26

### Perbaikan bug
- `acac159` Transaksi Spot dicatat setelah fee, sesuai struk Indodax: jumlah BTC di BUY adalah yang diterima, dan nominal SELL adalah rupiah yang diterima. Rumus PNL, form, Export CSV, dan impor scanner ikut disesuaikan, dan data lama dikoreksi lewat dua file di `database/update/`. Detail: [fixes/2026-12-23-spot-setelah-fee.md](superpowers/fixes/2026-12-23-spot-setelah-fee.md). Deploy: lokal sejak 2026-12-23; VPS sejak 2026-12-26
- `64e9624` Angka R sinyal berjalan di halaman Cycle (keterangan bulatan dan kotak "Sinyal") mengikuti harga live tiap 10 detik; sebelumnya memakai close harian terakhir walau ditulis "sekarang". Sinyal, statistik, dan alert Telegram tidak berubah. Detail: [fixes/2026-12-23-r-harga-live.md](superpowers/fixes/2026-12-23-r-harga-live.md). Deploy: lokal sejak 2026-12-23; VPS sejak 2026-12-26

### Dokumen
- [`USULAN.md`](USULAN.md): daftar usulan fitur yang belum dikerjakan, dan hasil backtest dua ide (short di bull saat zona waspada, long di jendela WCL).

## 2026-12-22

### Fitur
- `9cc537d` Layer **DCL 60 hari** di chart Cycle, awalnya mati dan bisa dinyalakan lewat tombol di bawah chart: tanda DCL menurut jadwal (low terendah di hari ke-40 sampai 80 setelah tanda sebelumnya) dengan tanggal dan "mid" (+60 hari), dan kotak perkiraan berikutnya (mid ± 6 hari). Info saja: deteksi DCL/WCL, sinyal, statistik, dan alert Telegram tidak berubah. Penjelasan ada di bagian Aturan. Deploy: lokal sejak 2026-12-22; VPS sejak 2026-12-26
- `307ac1b` Folder `database/`: `init/` untuk backup awal (skema masuk git, isi lengkap hanya di Mac karena repo publik) dan `update/` untuk perubahan tabel atau data dengan nama file sampai menit. Skrip `scripts/db.py` membuat backup, membuat file update, dan menjalankan yang tertunda satu kali saja (dicatat di tabel `db_updates`). Detail: [database/README.md](../database/README.md). Deploy: VPS sejak 2026-12-26

### Perbaikan bug
- `307ac1b` `scripts/seed_dev.py` menolak jalan bila `COOKIE_SECURE=true`, supaya akun `dev` dengan password yang tertulis di repo publik tidak terpasang di VPS. Deploy: VPS sejak 2026-12-26

### Dokumen
- Panduan VPS: langkah impor database, cek akses Indodax dan Telegram, backup sebelum update, izin folder backup 700, password database tidak lagi muncul di daftar proses, `mysqldump --no-tablespaces` (tanpa pesan error PROCESS), dan batas ukuran request 1 MB di Caddy.
- [`prompt-agent-vps.md`](prompt-agent-vps.md): prompt Claude CLI di VPS untuk deploy pertama (VPS baru atau existing) dan update rutin.

## 2026-12-19

### Fitur
- `e3f0fde` Penanda loading di setiap tombol yang menunggu backend: spinner dan teks proses (Masuk…, Keluar…, Menyimpan…, Mengirim…, Mengganti…, Menghapus…, Mengekspor…), tombol tidak bisa diklik dua kali selama proses. Berlaku di Login, Logout, Setting (simpan, tes Telegram, ganti password), dan Spot (simpan transaksi, hapus, Export CSV); tabel riwayat Spot menampilkan "Memuat riwayat…" saat dimuat atau difilter. Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26
- `cb01498` Halaman Spot menampilkan jam pembaruan terakhir (WIB, sampai detik) di legenda chart dan di judul kartu ringkasan, supaya terlihat halaman tetap diperbarui walau harga BTC/IDR Indodax sedang diam (pasar sepi, cache Cloudflare Indodax 30 detik). Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26
- `6ebe197` Chart Spot diperbarui tiap 10 detik seperti Cycle (sebelumnya 20 detik; cache Indodax di server 5 detik), dengan info di legenda seperti Cycle: "live · harga · diperbarui tiap 10 detik", atau "live terputus, menampilkan data terakhir" bila gagal. Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26
- `abbdb62` Aplikasi hanya memakai MySQL: opsi SQLite dihapus, `DATABASE_URL` wajib diisi dengan URL `mysql+pymysql://`; tanpa itu aplikasi, CLI, dan migrasi berhenti dengan pesan contoh URL (nilai URL tidak ditampilkan). Test tetap memakai SQLite in-memory. Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26
- `b626fb3` Halaman Spot: tombol Hapus di riwayat berwarna merah, popup konfirmasi hapus dirapikan (ringkasan transaksi, daftar detail, peringatan, tombol Batal/Ya hapus sama lebar, fokus awal di Batal), dan tabel riwayat muat di kartu (waktu dua baris). Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26
- `d733955` Tombol **Auto fit** di sebelah timeframe pada chart Cycle dan Spot (tampilkan semua candle yang dimuat dan skala harga otomatis). Di halaman Spot, simulasi DCA langsung menggambar garis titik-titik **Avg simulasi** di chart (IDR atau USDT) dan hilang saat Reset. Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26
- `0d977db` Deretan tombol timeframe dan Auto fit di chart Cycle diberi jarak dari tepi kartu (sebelumnya menempel ke pojok); di HP bisa digeser ke samping. Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26
- `5636b71..df79d4c` Halaman **Spot** (`/spot`) untuk BTC spot Indodax, disalin dari halaman `/spot` mexc-ai-setup-scanner (BTC saja, gaya aplikasi ini): avg buy, modal, floating/realized/total PNL, chart BTCIDR Indodax dengan garis avg buy dan tanda beli/jual, simulasi DCA, riwayat dengan edit/hapus, export CSV, tabel `spot_transactions` (migrasi `0003`), dan skrip `scripts/import_spot_from_scanner.py`. Dua koreksi dari kode scanner: total PNL tidak lagi mengurangi fee dua kali, dan jual melebihi saldo ditolak. Detail: [specs/2026-12-19-spot-indodax.md](superpowers/specs/2026-12-19-spot-indodax.md). Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26
- `a0ce997` Paket Python diganti nama dari `bot` ke `bti`: aplikasi kini dijalankan dengan `.venv/bin/python -m bti` dan user dibuat dengan `python -m bti.cli set-password`. Unit systemd, `scripts/local.sh`, panduan deploy, dan `CLAUDE.md` ikut diperbarui. Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26

### Perbaikan bug
- `ea5771b` Hardening keamanan hasil audit: header keamanan (CSP, anti-clickjacking, HSTS bila HTTPS), batas 4 percobaan login atau ganti password per IP per 5 menit (satu IP tidak bisa lagi mengunci akun), kegagalan login kedaluwarsa setelah 5 menit (migrasi `0002`), `.env.*` di-ignore, versi dependensi dikunci, unit systemd diperketat. Detail: [fixes/2026-12-19-security-hardening.md](superpowers/fixes/2026-12-19-security-hardening.md). Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26

### Fitur
- `(commit ini)` Nama aplikasi jadi **BTC Crypto Trade and Investment** (judul halaman, topbar, login, pesan tes Telegram, dokumen); di HP topbar memakai "BTC CT&I". Folder, database, dan nama service tetap `btc-trade-investment`. Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26
- `210e870` Aplikasi baru **BTC Trade and Investment**: salinan fitur Cycle dari btc-ai-bot (halaman Cycle, login, Setting dengan Telegram di database, harga topbar dari Binance, database sendiri, port 8002). Deploy: lokal sejak 2026-12-19; VPS sejak 2026-12-26

### Dokumen
- Status penanda loading di tombol dan jam pembaruan halaman Spot: aktif di lokal.
- Status Auto fit, garis avg simulasi, perbaikan tampilan Spot, hanya MySQL, dan pembaruan Spot tiap 10 detik: aktif di lokal.
- Status halaman Spot: aktif di lokal, 17 transaksi BTCIDR dari scanner disalin ke database lokal.
- `CLAUDE.md`, panduan deploy (lokal, VPS baru, VPS yang sudah menjalankan app lain), contoh service systemd dan Caddyfile, `README.md`, serta tabel status di `docs/superpowers/README.md` untuk aplikasi baru ini.
