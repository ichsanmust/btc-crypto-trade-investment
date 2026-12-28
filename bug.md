# Temuan audit aplikasi

Status: Diperbaiki di branch `feat/perbaikan-audit` 2026-12-28 (commit `9bd1795`, `a0a07e9`, dan `9674239`), belum di `main`. Tanggal audit: 2026-12-28, di commit `d224d76`.

Semua temuan (L1-L13, T1-T10, K1-K5, K7-K9) dan semua usulan di bagian D sudah dikerjakan. **K6 sengaja belum**: perlu mengubah struktur database dan hanya berguna kalau fitur pasangan dikembangkan. Catatan per bug ada di [`docs/superpowers/fixes/`](docs/superpowers/fixes/). Uraian di bawah adalah keadaan saat audit, jadi nomor barisnya mengikuti kode lama.

Isi file ini: apa yang salah, apa yang sebaiknya diperbaiki, dan usulan peningkatan logika serta tampilan. Semuanya diurutkan dari yang paling penting. Kode aplikasi tidak diubah selama audit.

**Cara cek:** membaca seluruh kode aplikasi (`bti/`), menjalankan skrip uji kecil, dan membuka aplikasi dengan data contoh di 1440, 1280, 800x1280, 393x852, dan 852x393. Test yang ada lolos semua (279), jadi temuan di bawah belum tertangkap test.

**Arti kolom Bukti**
- *Diuji*: masalahnya muncul saat dijalankan.
- *Dilihat*: tampak atau diukur di browser.
- *Kode*: disimpulkan dari membaca kode, belum dicoba.

## Ringkasan urutan pengerjaan

| Urutan | Kode | Masalah | Jenis | Tingkat | Bukti |
|---|---|---|---|---|---|
| 1 | L1 | Alert sinyal Cycle hilang kalau Telegram gagal sekali | Logika | Tinggi | Diuji |
| 2 | L2 | Total PNL salah saat harga Indodax tidak ada | Logika | Tinggi | Diuji |
| 3 | L3 | Harga lama tampil sebagai "diperbarui" sekarang | Logika | Tinggi | Diuji |
| 4 | L4 | Sinyal yang sudah kena stop masih terlihat berjalan | Logika | Tinggi | Kode |
| 5 | L5 | Ukuran posisi di Telegram beda dengan di web | Logika | Sedang | Diuji |
| 6 | T1 | Layar HP bisa tertahan di chart saat digulir | Tampilan | Sedang | Kode |
| 7 | T2 | Isian form hilang kalau area luar tersentuh | Tampilan | Sedang | Dilihat |
| 8 | L6 | Transaksi masa depan diterima, harga ekstrem membuat error 500 | Logika | Sedang | Diuji |
| 9 | L7 | Harga di form berhenti diperbarui | Logika | Sedang | Kode |
| 10 | T3 | Level DCA tersentuh tidak terlihat di atas | Tampilan | Sedang | Dilihat |

Sisanya ada di bagian masing-masing.

## A. Logika

### L1. Alert sinyal Cycle hilang kalau Telegram gagal sekali (Tinggi)
- **Salah:** di [`service.py`](bti/cycle/service.py) baris 118-131, hanya pengingat 4-year low yang dicatat gagal. Sinyal long/short, keluar posisi, dan zona waspada tetap ditandai terkirim walaupun Telegram menolak.
- **Bukti:** pengiriman dibuat gagal; alert ditandai terkirim, dan pengecekan berikutnya tidak mengirim apa pun.
- **Akibat:** satu gangguan internet bisa membuat sinyal masuk atau keluar tidak pernah sampai.
- **Perbaikan:** tandai hanya yang benar-benar terkirim, untuk semua jenis alert. Selain itu `_maybe_alert` (baris 86-92) menganggap hari itu selesai walaupun ada yang gagal, jadi pengingat 4-year low pun baru dicoba lagi besok. Ulangi di putaran 5 menit berikutnya selama masih ada yang gagal. Alert Spot sudah memakai cara yang benar.

### L2. Total PNL salah saat harga Indodax tidak ada (Tinggi)
- **Salah:** [`calc.py`](bti/spot/calc.py) baris 199 menganggap floating PNL nol kalau harga live kosong.
- **Bukti:** data contoh yang sebenarnya rugi Rp 5,300,000 tampil sebagai untung Rp 100,000 (+0.67%).
- **Kapan terjadi:** aplikasi baru menyala dan Indodax belum bisa dihubungi.
- **Perbaikan:** kalau masih memegang BTC dan harga kosong, Total PNL juga kosong ("—"). Realized PNL tetap tampil.

### L3. Harga lama tampil sebagai "diperbarui" sekarang (Tinggi)
- **Salah:** saat Indodax gagal, `ticker()` di [`indodax.py`](bti/spot/indodax.py) baris 47-49 memberi harga terakhir tanpa batas umur. Halaman menulis jam browser, bukan jam harga ([`spot.js`](bti/web/static/spot.js) baris 370-376 dan 403).
- **Bukti:** harga berumur 5 jam tetap diberikan tanpa tanda apa pun. Hanya alert Telegram yang membatasi umur harga.
- **Perbaikan:** API mengirim waktu harga diambil. Halaman menampilkan waktu itu, dan memberi tanda kuning kalau lebih dari 1-2 menit.

### L4. Sinyal yang sudah kena stop masih terlihat berjalan (Tinggi)
- **Salah:** `liveR` di [`cycle-math.js`](bti/web/static/cycle-math.js) hanya melihat harga saat ini. Aturan stop memakai low atau high harian.
- **Contoh:** harga menyentuh stop pukul 14.00 lalu naik lagi. Kartu bisa menampilkan R positif dan "berjalan", padahal hasil akhirnya -1R. Alert keluar baru dikirim setelah candle harian tutup pukul 07.00 WIB.
- **Perbaikan:** pakai juga low/high candle harian yang sedang berjalan, tampilkan "stop tersentuh hari ini", dan pertimbangkan alert Telegram saat itu juga. Data candle berjalan sudah tersedia, tetapi mengikuti timeframe yang dibuka, jadi perlu selalu mengambil candle harian.

### L5. Ukuran posisi di Telegram beda dengan di web (Sedang)
- **Salah:** Telegram selalu menghitung dengan risiko 1% ([`alerts.py`](bti/cycle/alerts.py) baris 30-36). Kalkulator web memakai bawaan 2% untuk long dan 1% untuk short, atau angka isian.
- **Bukti:** untuk sinyal long yang sama, Telegram menulis 7% saldo dan web 14% saldo.
- **Penyebab lanjutan:** saldo dan risiko hanya disimpan di browser, jadi laptop, HP, dan tablet juga bisa berbeda.
- **Perbaikan:** simpan saldo dan risiko di server, lalu dipakai bersama oleh web dan Telegram.

### L6. Validasi transaksi longgar (Sedang)
- **Salah:** `TxCreate` dan `TxUpdate` di [`spot_api.py`](bti/web/spot_api.py) baris 33-56 tidak punya batas atas angka dan tanggal. Form juga tidak membatasi tanggal.
- **Bukti:** transaksi tahun 2099 dan tahun 1000 diterima. Harga `1e30` menghasilkan error 500, bukan pesan yang jelas.
- **Perbaikan:** tolak waktu di masa depan dan sebelum 2010, beri batas angka seperti di `TargetBody`, dan isi `max` pada kolom waktu.

### L7. Harga di form berhenti diperbarui (Sedang)
- **Salah:** pembaruan 10 detik berhenti selama dialog terbuka ([`spot.js`](bti/web/static/spot.js) baris 1096-1097), sedangkan tombol "Pakai harga live" memakai harga dari pembaruan terakhir (baris 915-918).
- **Akibat:** form yang dibiarkan terbuka 10 menit mengisi harga 10 menit lalu.
- **Perbaikan:** ambil harga baru saat tombol ditekan dan tampilkan jamnya.

### L8. Level DCA dianggap penuh walaupun baru terisi sedikit (Sedang)
- **Kondisi:** ini sesuai spec 2026-12-23, bukan salah kode. Satu BUY dianggap memenuhi level ([`plan.py`](bti/spot/plan.py) baris 29-32).
- **Bukti:** level Rp 10,000,000 yang baru dibeli Rp 100,000 dihitung tidak butuh dana lagi, dan alert-nya berhenti.
- **Usulan:** status "terisi sebagian" dengan sisa nominal. Perlu keputusan pemilik karena mengubah aturan.

### L9. 4-year low bisa diisi dengan tanggal yang salah (Sedang)
- **Salah:** `new_low` di [`fouryear.py`](bti/cycle/fouryear.py) baris 30-41 menerima tanggal mana pun sejak awal jendela, walaupun bukan low terendah.
- **Bukti:** tanggal dengan low 100 diterima, padahal low terendah di data uji 81.
- **Akibat:** salah tanggal mengubah fase menjadi bull dan menghentikan sinyal short baru.
- **Perbaikan:** tampilkan peringatan dan minta konfirmasi kalau ada low yang lebih rendah.

### L10. Permintaan ke Indodax bertumpuk (Sedang)
- **Salah:** `ticker()` tidak punya kunci dan tidak mengingat kegagalan. Empat permintaan bersamaan menghasilkan empat panggilan ke Indodax, padahal seharusnya satu.
- **Bukti:** diuji, 4 panggilan. Saat Indodax mati, setiap permintaan mencoba lagi dan bisa menunggu sampai 10 detik.
- **Perbaikan:** satu kunci supaya hanya satu panggilan berjalan, dan jeda singkat setelah gagal. Pakai ulang koneksi HTTP, jangan membuat klien baru tiap panggilan.

### L11. Data dikirim ulang terlalu sering (Sedang)
- **Salah:** halaman Spot memanggil empat API setiap 10 detik. API chart mengirim semua candle dan transaksi, sekitar 94 KB sebelum kompresi, walaupun hanya candle terakhir yang berubah.
- **Perbaikan:** satu API ringan untuk harga, ringkasan, BUY terbuka, dan rencana. Candle penuh hanya dimuat saat halaman dibuka atau timeframe diganti.

### L12. Akses database bisa menahan seluruh aplikasi (Sedang)
- **Salah:** beberapa fungsi `async` membaca database secara langsung: `/api/health`, `/api/settings`, tes Telegram ([`api.py`](bti/web/api.py) baris 118-175), pengecekan WebSocket, dan pembacaan token di `Notifier`.
- **Akibat:** kalau MySQL lambat, semua permintaan ikut menunggu. `/api/health` juga terbuka tanpa login.
- **Bukti:** kode.
- **Perbaikan:** ubah menjadi fungsi biasa atau pindahkan ke thread, dan beri batas waktu koneksi MySQL.

### L13. Catatan kecil logika (Rendah)
- Dua permintaan simpan yang bersamaan bisa lolos pengecekan saldo, dan transaksi yang sama persis bisa tersimpan dua kali tanpa peringatan (yang kedua sudah diuji).
- Filter riwayat BUY/SELL yang diganti cepat bisa menampilkan hasil filter sebelumnya, karena jawaban lama tidak dibuang.
- Kalau dua zona waspada aktif bersamaan, kartu Cycle hanya menyebut satu; halaman Spot menyebut keduanya.
- Kalau pembaruan data siklus gagal, kartu Cycle yang sudah tampil diganti pesan error, dan baru dicoba lagi 5 menit kemudian.
- Pesan password pendek masih berbahasa Inggris: "password must be at least 10 characters".
- Catatan yang diawali `=` masuk apa adanya ke CSV, jadi Excel bisa membacanya sebagai rumus.

## B. Tampilan

### T1. Layar HP bisa tertahan di chart saat digulir (Sedang)
- **Salah:** kedua chart memakai pengaturan bawaan, yaitu geser vertikal menggerakkan chart (`vertTouchDrag` aktif). Tinggi chart di HP 340-380px.
- **Akibat:** menggulir halaman dari atas chart bisa macet.
- **Bukti:** kode; belum dicoba dengan sentuhan asli di iPhone atau tablet.
- **Perbaikan:** matikan `vertTouchDrag`. Geser ke samping dan cubit tetap jalan.

### T2. Isian form hilang kalau area luar tersentuh (Sedang)
- **Salah:** menekan latar atau Esc langsung menutup form ([`spot.js`](bti/web/static/spot.js) baris 782 dan 792).
- **Bukti:** harga yang sudah diketik hilang setelah form tertutup dan dibuka lagi.
- **Perbaikan:** kalau sudah ada isian, tanya dulu atau simpan sementara.

### T3. Hal yang perlu ditindak ada di bawah chart (Sedang)
- **Salah:** "3 level tersentuh, dana kurang" dan target jual tersentuh hanya terlihat di tab di bawah chart. Di HP letaknya sekitar 1,090px dari atas, lebih dari satu layar.
- **Perbaikan:** satu baris ringkas di kartu paling atas yang membuka tab terkait. Tampil hanya kalau ada yang perlu dilihat.

### T4. Fokus keyboard hilang saat data diperbarui (Sedang)
- **Salah:** kalkulator Cycle dibuat ulang setiap angka diubah, dan tabel rencana DCA dibuat ulang tiap 10 detik.
- **Bukti:** setelah mengubah Saldo, fokus kembali ke awal halaman, jadi Tab tidak lanjut ke Risiko. Tombol titik tiga di tabel rencana juga kehilangan fokus.
- **Perbaikan:** perbarui angkanya saja, jangan membuat ulang isian. Tabel BUY terbuka sudah menjaga fokus dan bisa jadi contoh.

### T5. Gambar chart Cycle melewati sumbu harga (Sedang)
- **Salah:** batas kanan lapisan gambar dikunci 62px (`.cycle-overlay` di [`app.css`](bti/web/static/app.css)), sedangkan lebar sumbu berubah mengikuti angka.
- **Bukti:** lewat 9px di HP dan 8px di 1280px. Kotak rencana menutupi label harga.
- **Perbaikan:** ambil lebar sumbu dari chart, seperti halaman Spot.

### T6. Tanda minus Rupiah tidak konsisten (Sedang)
- **Salah:** untung ditulis `+Rp 78,000`, rugi ditulis `Rp −946,018`. Telegram menulis `-Rp`.
- **Perbaikan:** samakan menjadi `−Rp 946,018` di semua tempat.

### T7. Tab di Spot turun menjadi tiga baris di HP (Sedang)
- **Salah:** label "3 level tersentuh, dana kurang" membuat tiga tab bertumpuk.
- **Perbaikan:** cukup angka atau titik kuning di tab. Keterangannya ada di dalam tab.

### T8. Penjelasan yang tidak bisa dibuka di layar sentuh (Sedang)
- **Salah:** arti tombol layer chart dan "Realized PNL jual beli pendek" hanya ada di `title`, yang muncul lewat mouse. Penjelasan zona waspada di chart tidak pernah muncul karena lapisannya tidak menerima mouse.
- **Perbaikan:** pakai ikon **i** yang sudah ada di halaman Setting.

### T9. Hapus token dan chat id memakai saklar (Sedang)
- **Salah:** "Hapus token tersimpan" terlihat seperti pengaturan nyala/mati, sama dengan saklar alert di bawahnya. Saklar ini juga tetap tampil saat belum ada token, tanpa tanda tidak aktif.
- **Perbaikan:** tombol kecil "Hapus" dengan konfirmasi di samping tulisan "tersimpan", dan sembunyikan kalau kosong. Halaman jadi lebih pendek dan kotak di dalam kotak berkurang.

### T10. Catatan kecil tampilan (Rendah)
- Penanda "sudah dijual" dan "dijual sebagian" hampir sama di ukuran 9-13px. Bedakan dengan isi penuh dan setengah.
- Bulan di sumbu chart berbahasa Inggris (May, Oct, Dec), sedangkan teks lain Mei, Okt, Des.
- Harga BTC di bagian atas tidak menyebut USDT, padahal halaman Spot memakai Rupiah.
- Bagian atas dan menu bawah sedikit tembus, jadi teks di belakangnya terlihat samar. Pakai hitam penuh.
- Halaman tidak punya judul utama (`h1`), semua bagian langsung `h3`. Ini menyulitkan pembaca layar.
- Setelah sesi habis, login selalu membuka Cycle, bukan halaman terakhir.
- Gagal export CSV memakai kotak `alert()` bawaan browser, beda dengan pesan lain.

## C. Pola kode yang sebaiknya dirapikan

| Kode | Pola | Sebaiknya |
|---|---|---|
| K1 | `spot.js` 1,102 baris dan `cycle.js` 906 baris berisi chart, form, tabel, dan pemuatan data sekaligus. `openForm` sendiri sekitar 165 baris | Pecah per bagian: chart, form transaksi, tabel, rencana |
| K2 | Nama bulan, zona WIB, font, dan fungsi `tile` ditulis ulang di 2-3 file JS | Satu tempat di `shell.js` |
| K3 | Aturan ditulis dua kali: leverage maksimal di Python dan JS, angka 40 hari, 55-75 hari, dan 28-32 minggu di JS | Server mengirim hasil atau angkanya |
| K4 | Angka riwayat di Panduan ("102 sinyal, PF 2.12") ditulis tetap di `cycle.html`, jadi akan basi | Ambil dari statistik yang sudah dihitung |
| K5 | `detect.py` dan `signals.py` saling memanggil, dan perhitungan DCL diulang tiga kali per pembaruan | Pindahkan `replay_dcl` ke modul sendiri, hitung sekali |
| K6 | Pasangan BUY disimpan sebagai teks "12,9", dan level rencana tanpa foreign key | Tabel penghubung. Kerjakan hanya kalau fitur pasangan dikembangkan |
| K7 | Fungsi internal berawalan `_` dipakai lintas file (`_side`, `_utc`, `_netloc`) | Beri nama publik |
| K8 | Logika JS hampir tidak punya test, dan tidak ada test otomatis di GitHub | Tambah test perilaku JS, jalankan pytest di setiap push |
| K9 | Sisa lama: "BotRunner" di `service.py`, `bot/cycle` di changelog, warna `upVol` dan `downVol` tidak terpakai | Hapus |

## D. Usulan peningkatan

Diurutkan dari manfaat terbesar. Semuanya disetujui pemilik dan dikerjakan 2026-12-28.

### Logika
1. **Alert yang bisa dipercaya.** Selesaikan L1, lalu tampilkan di Setting: alert terakhir terkirim, yang gagal, dan alasannya.
2. **Peringatan data macet.** Kirim Telegram kalau data Binance atau Indodax tidak masuk selama beberapa jam. Sekarang tidak ada pemberitahuan apa pun.
3. **Alert stop saat itu juga** (lanjutan L4), tidak menunggu candle harian tutup.
4. **Pengaturan yang sama di semua perangkat** (lanjutan L5): saldo, risiko, dan pilihan layer chart.
5. **Level DCA terisi sebagian** (lanjutan L8).
6. **Peringatan transaksi ganda** kalau waktu, harga, dan jumlahnya sama.

### Tampilan
1. **Baris "Perlu dilihat"** di atas halaman Spot (lanjutan T3).
2. **Umur harga yang jujur**: jam harga dan tanda kuning kalau lama (lanjutan L3).
3. **Form transaksi lebih pendek**: Exchange dan Catatan dilipat, karena jarang diubah.
4. **Setting lebih ringkas**: token dan chat id cukup satu baris status dengan Ubah dan Hapus.
5. **Riwayat lebih pendek di HP**: lima transaksi dulu, sisanya lewat tombol, seperti BUY terbuka. Dengan data contoh halaman Spot mencapai sekitar 3,800px.

## Yang sudah baik
- Hitungan rata-rata beli, fee, dan pasangan jual jelas dan punya test.
- Tidak ada halaman yang melebar ke samping di ukuran yang dicek, dan di Cycle ukuran HP tidak ada teks di bawah 12px.
- Login, sesi, dan header keamanan rapi. Token Telegram tidak pernah dikirim utuh ke browser.

## Belum dicek
- iPhone dan tablet asli, termasuk sentuhan (T1) dan pembesaran halaman di Safari.
- Data dan log di VPS.
- Pengiriman Telegram sungguhan; kegagalannya disimulasikan.
