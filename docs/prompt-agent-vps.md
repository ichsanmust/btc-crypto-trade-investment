# Prompt untuk Claude CLI di VPS

Salin salah satu blok ke Claude CLI di VPS. Jalankan Claude dengan user biasa yang punya `sudo`, bukan `root`.

## Sebelum deploy pertama (di Mac)

Ambil backup terbaru, lalu kirim ke VPS. Lewati bila ingin mulai dengan database kosong.

```bash
.venv/bin/python scripts/db.py backup
```

```bash
scp "$(ls database/init/*_full.sql.gz | tail -1)" <user_ssh>@<IP_VPS>:btcti_full.sql.gz
```

---

## Prompt 1: deploy pertama

Isi bagian PILIHAN (ganti semua `<...>`).

```text
Deploy aplikasi BTC Crypto Trade and Investment di VPS ini.

PILIHAN
- Panduan: <baru | existing>
  baru = VPS kosong, pakai docs/deploy-vps.md
  existing = VPS sudah menjalankan btc-ai-bot, pakai docs/deploy-vps-existing.md
- IP publik VPS: <IP_VPS>
- Alamat app: https://btc-trade-investment.<IP_VPS>.sslip.io
- Isi database: <impor | kosong>   (impor = file ~/btcti_full.sql.gz yang sudah saya kirim)
- Backup harian: <ya | tidak>

LANGKAH
1. Ambil panduannya ke folder sementara, tanpa memasang apa pun:
   git clone --depth 1 https://github.com/ichsanmust/btc-crypto-trade-investment.git ~/btcti-panduan
   Baca seluruh panduan yang saya pilih dan database/README.md. Ikuti panduan itu, termasuk bagian
   "Instruksi untuk AI Agent".
2. Jalankan Tahap 0 (hanya membaca). Laporkan hasilnya dalam tabel singkat, sebutkan setiap kondisi STOP,
   ajukan pertanyaan yang belum terjawab di PILIHAN, lalu TUNGGU jawaban saya. Bila kondisi VPS tidak cocok
   dengan panduan yang saya pilih, katakan dan berhenti.
3. Setelah saya setuju, kerjakan tahap demi tahap. Setelah tiap tahap, tulis satu baris: berhasil atau gagal,
   dan buktinya. Bila ada yang gagal, berhenti dan jelaskan; jangan mencoba jalan lain di luar panduan.
4. Bila saya memilih impor, jalankan hanya ke database kosong, sebelum migrasi. Setelah itu laporkan jumlah
   baris tiap tabel, tanpa isinya.
5. Akhiri dengan tahap Verifikasi, lalu laporkan: alamat aplikasi, hasil health, commit yang terpasang, hal yang
   belum bisa kamu cek, dan yang harus saya lakukan sendiri.

ATURAN
- Jangan menampilkan isi .env, password, token Telegram, isi file dump, atau data transaksi. Password login saya
  ketik sendiri; cukup beri saya perintahnya.
- Jangan menjalankan scripts/seed_dev.py atau pytest di VPS.
- Port 8002 dan 3306 tidak boleh terbuka ke publik.
- Jangan menghapus database, user, folder, atau file dump tanpa persetujuan saya.
- Untuk "existing": ikuti bagian "Peta aplikasi di VPS" di docs/deploy-vps-existing.md. Jangan menyentuh atau
  membaca apa pun milik dua app lain di peta itu. Caddyfile hanya ditambah, dibackup dulu, divalidasi, lalu
  reload (bukan restart). Jalankan cek kesehatan semua app sebelum dan sesudahnya, dan tunjukkan hasilnya.
```

---

## Prompt 2: update rutin

Pakai setiap kali ada perubahan yang sudah di-merge ke `main`.

```text
Update aplikasi BTC Crypto Trade and Investment di /opt/btc-trade-investment ke versi terbaru branch main.

1. PERIKSA DULU, jangan mengubah apa pun:
   - cek kesehatan semua app (blok di bagian "Peta aplikasi di VPS", docs/deploy-vps-existing.md; bila belum ada
     di versi terpasang, baca dengan git show origin/main:docs/deploy-vps-existing.md setelah git fetch).
     Bila app lain terpasang tetapi tidak sehat, berhenti dan laporkan.
   - curl -s http://127.0.0.1:8002/api/health (pakai port dari APP_PORT bila berbeda)
   - sebagai user btcti: git status --short (harus kosong), git fetch, lalu git log --oneline HEAD..origin/main
   - git diff --stat HEAD..origin/main -- requirements.txt migrations database/update deploy docs/CHANGELOG.md
   - baca bagian baru di docs/CHANGELOG.md dan file baru di migrations/versions dan database/update
     (pakai git show origin/main:<file>)
   Bila tidak ada commit baru, katakan dan selesai. Selain itu laporkan singkat: apa yang berubah, apakah database
   ikut berubah, apakah ada perubahan di folder deploy/, dan risikonya. Lalu TUNGGU persetujuan saya.

2. SETELAH SAYA SETUJU, jalankan satu per satu dan berhenti bila ada yang gagal:
   cd /opt/btc-trade-investment
   sudo -u btcti git rev-parse HEAD                  (catat sebagai versi lama)
   sudo -u btcti .venv/bin/python scripts/db.py backup --full-only --out data/backups
   sudo -u btcti git pull --ff-only
   sudo -u btcti .venv/bin/pip install -r requirements.txt
   sudo -u btcti .venv/bin/python scripts/db.py status
   sudo -u btcti .venv/bin/python scripts/db.py apply
   sudo systemctl restart btc-trade-investment
   Bila deploy/btc-trade-investment.service berubah: tunjukkan bedanya dengan yang terpasang di
   /etc/systemd/system, minta persetujuan saya, lalu salin dan daemon-reload sebelum restart.
   Bila deploy/Caddyfile.example berubah: tunjukkan saja bedanya, jangan menimpa /etc/caddy/Caddyfile.

3. VERIFIKASI: tunggu 10 detik, cek health ("status":"ok" dan "db":true), halaman /login lewat alamat publik (200),
   dan journalctl -u btc-trade-investment -n 50 --no-pager tanpa error. Ulangi cek kesehatan
   semua app; hasil dua app lain harus sama seperti sebelum update.

4. BILA GAGAL: jangan rollback sendiri. Laporkan log yang relevan, versi lama, dan lokasi backup, lalu usulkan
   langkahnya dan tunggu saya. Bila ada migrasi yang sudah jalan, kode lama akan menolak start sampai
   migrasinya di-downgrade; sebutkan itu di usulanmu.

5. LAPORAN AKHIR: versi lama dan baru, update database yang dijalankan, lokasi backup, dan hasil verifikasi.

ATURAN: jangan menyentuh atau membaca apa pun milik app lain di VPS ini. Jangan menampilkan isi .env, token, isi backup, atau data transaksi. Jangan mengubah kode, membuat commit,
atau push dari VPS. Jangan mengimpor file init/ lagi. Jangan menjalankan apt upgrade atau me-restart MySQL
dan Caddy. Jangan menghapus backup tanpa persetujuan saya.
```

Setelah update berhasil, kolom Deploy di `docs/CHANGELOG.md` diperbarui dari Mac.
