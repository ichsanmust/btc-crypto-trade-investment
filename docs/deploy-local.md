# Panduan Deploy Lokal (macOS): BTC Crypto Trade and Investment

Menjalankan aplikasi di Mac sendiri dengan MySQL lokal. Ada dua cara menjalankan (Tahap 6):

- **A. Manual di terminal** (`caffeinate -is .venv/bin/python -m bti`): sederhana, berhenti saat terminal ditutup.
- **B. Layanan launchd**: auto-start saat login, auto-restart bila crash, Mac tidak tidur selama aplikasi jalan.

Padanan lokal dari [`deploy-vps.md`](deploy-vps.md): launchd menggantikan systemd, dan tidak perlu reverse proxy karena halaman hanya dibuka dari Mac ini. Semua langkah memakai `scripts/local.sh` dari folder project (`scripts/local.sh help` menampilkan daftar perintah).

Aplikasi ini hanya menampilkan informasi (halaman Cycle, sinyal, dan alert Telegram). Tidak ada order atau trading.

---

## Instruksi untuk AI Agent (Claude CLI / Claude desktop) — baca dulu

**Aturan:**

1. **Rahasia:** jangan membaca, mencetak, atau mengirim isi `.env` ke chat. Untuk mengecek, tampilkan **nama variabel saja** (perintah di Tahap 3). Password root MySQL, password login, dan token Telegram **diisi/diketik pemilik sendiri**.
2. **Langkah yang dijalankan pemilik** (butuh password yang diketik): Tahap 4 (`scripts/local.sh db`, password root MySQL) dan Tahap 5 (`set-password`). Agent menyiapkan perintahnya, misalnya di tab terminal, lalu menunggu pemilik selesai; setelah itu agent memverifikasi.
3. **Jangan memakai perintah yang tidak pernah selesai** (`scripts/local.sh logs`, `tail -f`) untuk dirimu sendiri; pakai `tail -n 50 data/logs/app.log`.
4. Memasang layanan launchd (Tahap 6B) menulis file di `~/Library/LaunchAgents` dan menjalankan aplikasi otomatis setiap login: **tanyakan pemilik dulu** apakah ingin cara A (manual) atau B (layanan).
5. Hanya **satu** aplikasi ini yang boleh jalan, di port **8002**. Port **8001** (btc-ai-bot) **jangan disentuh**.
6. `scripts/seed_dev.py` hanya untuk database lokal `btc_trade_investment`.

**Tanyakan ke pemilik:** cara jalan A atau B (Tahap 6), dan username login (misalnya `admin`).

---

## Aturan

- Rahasia (password DB) **hanya di `.env`** (chmod 600, tidak di-commit). Token Telegram tidak di `.env`, tetapi diisi di halaman Setting dan disimpan di database.
- `.env` hanya berisi `DATABASE_URL`, `APP_HOST`, `APP_PORT`, `COOKIE_SECURE` (lihat `.env.example`).
- Satu proses, satu worker, bind `127.0.0.1:8002`. Jangan ubah `APP_HOST` ke `0.0.0.0` (halaman jadi bisa diakses dari jaringan Wi-Fi).
- `COOKIE_SECURE=false` di lokal (HTTP). `true` hanya di VPS dengan HTTPS.

---

## Tahap 0: Pemeriksaan

```bash
cd "<folder project>"
for p in python3.13 python3.12 python3.11 python3; do command -v $p >/dev/null && echo "$p: $($p --version)"; done
nc -z 127.0.0.1 3306 && echo "MySQL jalan" || echo "MySQL TIDAK jalan"
ls /usr/local/mysql/bin/mysql 2>/dev/null || command -v mysql || echo "klien mysql tidak ditemukan"
lsof -nP -iTCP:8002 -sTCP:LISTEN || echo "port 8002 kosong"
test -f .env && echo ".env sudah ada" || echo ".env belum ada"
launchctl print gui/$(id -u)/com.btc-trade-investment >/dev/null 2>&1 && echo "layanan launchd terpasang" || echo "layanan launchd tidak terpasang"
curl -s -o /dev/null -w "data-api.binance.vision: %{http_code}\n" --max-time 8 https://data-api.binance.vision/api/v3/ping || echo "data-api.binance.vision: GAGAL"
```

**Berhenti dan tanyakan pemilik bila:**

- Tidak ada Python ≥ 3.11 (`python3` bawaan macOS adalah 3.9): pasang dari python.org atau `brew install python@3.12`.
- MySQL tidak jalan atau tidak terpasang: pasang MySQL 8 (installer resmi dev.mysql.com atau `brew install mysql`). Installer resmi: **System Settings → MySQL** → *Start MySQL Server* dan centang *Start MySQL when your computer starts up*. Homebrew: `brew services start mysql`.
- Port 8002 sudah dipakai (aplikasi lain masih jalan).
- `data-api.binance.vision` gagal: harga topbar dan chart Cycle tidak akan terisi. Kalau diblokir, alamatnya bisa diganti di Setting → Telegram dan data → Alamat data Binance dan Indodax, langsung berlaku tanpa restart.

---

## Tahap 1: Virtualenv

```bash
scripts/local.sh venv
```

Skrip memilih Python 3.11+ yang tersedia (atau `PYTHON=/path/python3.12 scripts/local.sh venv`).

---

## Tahap 2: `.env`

```bash
scripts/local.sh env
```

Membuat `.env` dari `.env.example` (**tidak menimpa** `.env` yang sudah ada) dengan:

- `DATABASE_URL` ke `btc_ti_user@127.0.0.1/btc_trade_investment` dengan **password acak** (huruf+angka, tidak dienkripsi; dilindungi `chmod 600`);
- `APP_HOST=127.0.0.1`, `APP_PORT=8002`, `COOKIE_SECURE=false`.

---

## Tahap 3: Telegram (opsional, pemilik)

Tidak ada yang perlu diisi di `.env` untuk Telegram. Token bot dan chat id diisi di halaman **Setting** setelah aplikasi jalan (Tahap 7), lalu tekan **Tes koneksi**. Saklar alert Cycle juga ada di Setting dan default-nya mati.

Agent mengecek isi `.env` tanpa membuka nilainya:

```bash
for k in DATABASE_URL APP_HOST APP_PORT COOKIE_SECURE; do
  v=$(grep "^$k=" .env | cut -d= -f2-); [ -n "$v" ] && echo "$k terisi" || echo "$k kosong"; done
```

---

## Tahap 4: Database MySQL (pemilik)

```bash
scripts/local.sh db
```

Meminta **password root MySQL** (diketik di terminal, tidak tersimpan), membuat database `btc_trade_investment` (utf8mb4) dan user `btc_ti_user` sesuai `DATABASE_URL`, lalu menjalankan migrasi. Aman diulang: bila user sudah ada, passwordnya disamakan dengan `.env`.

Agent memverifikasi:

```bash
.venv/bin/python -c "from sqlalchemy import create_engine, inspect; from bti.config import get_env; print(sorted(inspect(create_engine(get_env().database_url)).get_table_names()))"
```

Harus berisi antara lain `settings`, `bot_state`, `users`, `user_sessions`, `market_candles`, dan `alembic_version`.

---

## Tahap 5: Akun Login (pemilik)

```bash
.venv/bin/python -m bti.cli set-password --username admin
```

Password diketik di terminal (tidak tampil). Ulangi perintah yang sama untuk mengganti password. Untuk akun tes lokal, `.venv/bin/python scripts/seed_dev.py` membuat user `dev`; passwordnya ada di `scripts/seed_dev.py` (tidak ditulis di sini). Agent memverifikasi:

```bash
.venv/bin/python -c "from sqlalchemy import create_engine, text; from bti.config import get_env; e=create_engine(get_env().database_url); print([r[0] for r in e.connect().execute(text('select username from users'))])"
```

---

## Tahap 6: Menjalankan

Migrasi database jalan otomatis saat aplikasi start.

### A. Manual di terminal

```bash
caffeinate -is .venv/bin/python -m bti
```

Log tampil di terminal; **Ctrl+C** untuk berhenti. Tab terminal harus tetap terbuka; aplikasi tidak restart sendiri bila crash. Setelah mengubah `.env`: Ctrl+C lalu jalankan lagi. Bila sudah memakai aplikasi Caffeine, cukup `.venv/bin/python -m bti`.

Untuk agent: jalankan di tab terminal pemilik (bukan perintah yang ditunggu sampai selesai), lalu verifikasi dengan Tahap 7.

### B. Layanan launchd (otomatis)

```bash
scripts/local.sh install
```

Menulis `~/Library/LaunchAgents/com.btc-trade-investment.plist` dan langsung menjalankan aplikasi:

- **auto-start** setiap kali pemilik login ke macOS;
- **auto-restart** 10 detik setelah crash (`KeepAlive`);
- dibungkus `caffeinate -i -s` sehingga Mac tidak tidur selama aplikasi jalan (lihat Tahap 9);
- log ke `data/logs/app.log`.

Pastikan port 8002 kosong dulu (tidak ada aplikasi manual yang jalan). Melepas layanan: `scripts/local.sh uninstall`.

---

## Tahap 7: Verifikasi

```bash
sleep 8
curl -s http://127.0.0.1:8002/api/health; echo
scripts/local.sh status          # khusus cara B
tail -n 50 data/logs/app.log     # khusus cara B; cara A: lihat terminal
```

Sehat bila `"status":"ok"` dan `"db":true` (`degraded` di detik-detik awal wajar). Pemilik membuka `http://127.0.0.1:8002`, login, dan memastikan:

- header menampilkan **Feed live** dan harga BTC bergerak;
- halaman **Cycle** terbuka. Pada start pertama, data harian dari 2017 diambil dari Binance dan butuh **satu sampai dua menit**; chart masih kosong atau sebagian sampai selesai;
- di **Setting**, tombol **Tes koneksi** Telegram berhasil (bila token sudah diisi).

---

## Tahap 8: Perintah Sehari-hari (cara B)

| Perintah | Fungsi |
|---|---|
| `scripts/local.sh status` | status layanan + health |
| `scripts/local.sh logs` | ikuti log (Ctrl+C untuk keluar) |
| `scripts/local.sh restart` | restart (mis. setelah mengubah `.env`) |
| `scripts/local.sh stop` | hentikan sampai login berikutnya / `start` |
| `scripts/local.sh start` | jalankan lagi |
| `scripts/local.sh rotate` | potong log bila > 50 MB (simpan 1 cadangan `app.log.1`) |
| `scripts/local.sh uninstall` | hapus layanan sepenuhnya |

Setting (password, Telegram, saklar alert Cycle) diubah dari halaman **Setting** dan berlaku tanpa restart. Hanya perubahan `.env` yang butuh restart.

---

## Tahap 9: Supaya Jalan Terus (Sleep, Layar Mati, Terkunci)

Cara A dengan `caffeinate -is` dan cara B sama-sama mencegah Mac tidur selama aplikasi hidup, jadi aplikasi **Caffeine** tidak wajib; memakainya bersamaan juga tidak masalah.

| Kondisi | Aplikasi tetap jalan? |
|---|---|
| Layar mati (display sleep) | **Ya** |
| Layar terkunci / screensaver | **Ya** |
| Idle lama, pakai charger | **Ya** (`-i` dan `-s`) |
| Idle lama, pakai baterai | **Ya** (`-i`); baterai akan terkuras |
| **Lid ditutup** | **Tidak**, Mac tetap tidur, kecuali *clamshell mode* (charger + monitor eksternal + keyboard/mouse) |
| Tab terminal ditutup (cara A) | **Tidak** |
| Logout user macOS / Mac dimatikan | **Tidak**; cara B jalan lagi otomatis setelah login, cara A harus dijalankan ulang |

Tambahan yang disarankan: **System Settings → Battery → Options →** aktifkan *Prevent automatic sleeping on power adapter when the display is off*.

Saat Mac tidur, harga dan chart berhenti. Setelah aplikasi hidup lagi, harga kembali tersambung dan data Cycle disinkronkan ulang. Untuk layanan 24/7 sungguhan gunakan VPS.

---

## Tahap 10: Update dari Git

```bash
git pull
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python scripts/db.py apply   # file baru di database/update/
```

Lalu restart aplikasi: cara A Ctrl+C dan jalankan lagi; cara B `scripts/local.sh restart`. Migrasi database jalan otomatis saat aplikasi start.

---

## Tahap 11: Backup (opsional)

```bash
.venv/bin/python scripts/db.py backup --full-only --out data/backups
```

Hasilnya `data/backups/<waktu>_full.sql.gz` (hanya bisa dibaca pemilik, tidak masuk git). Isinya rahasia: token Telegram, hash password, dan transaksi. Sesi login tidak ikut.

### Mengembalikan backup

Restore **mengganti seluruh isi database** app ini dengan isi file. Transaksi Spot kembali ke keadaan saat backup dibuat. Matikan aplikasi dulu, lalu lihat rencananya (belum mengubah apa pun):

```bash
.venv/bin/python scripts/db.py restore data/backups/<file>_full.sql.gz
```

Bila nama database dan filenya benar, jalankan dengan `--yes`:

```bash
.venv/bin/python scripts/db.py restore data/backups/<file>_full.sql.gz --yes
```

Database diambil dari `.env`. Isi sekarang disimpan dulu di `data/backups/<waktu>_sebelum_restore_full.sql.gz`, dan backup dari versi lama langsung dimigrasikan. Perintah ini berhenti tanpa mengubah apa pun bila aplikasi masih jalan, file bukan backup app ini, atau database berisi tabel app lain. Setelahnya login ulang.

Jangan mengimpor file langsung dengan `mysql` ke database yang sudah dipakai: tabel yang lebih baru dari backup tertinggal, dan aplikasi gagal start.

---

## Troubleshooting

| Gejala | Penyebab / solusi |
|---|---|
| Header **Feed putus**, atau harga topbar tidak bergerak | Binance `data-api.binance.vision` tidak bisa diakses dari jaringan ini; cek log `data/logs/app.log` |
| Chart Cycle kosong atau sebagian | start pertama masih mengambil data 2017 (1–2 menit); tunggu, lalu muat ulang halaman |
| `scripts/local.sh venv`: "Butuh Python 3.11+" | pasang Python dari python.org / `brew install python@3.12` |
| `status` menunjukkan `last exit code` ≠ 0 dan aplikasi terus restart (cara B) | `tail -n 100 data/logs/app.log`; biasanya MySQL mati atau `DATABASE_URL` salah |
| `Can't connect to MySQL server on '127.0.0.1'` | start MySQL (Tahap 0), lalu restart aplikasi |
| `Access denied for user 'btc_ti_user'` | jalankan lagi `scripts/local.sh db` |
| `address already in use` port 8002 | ada aplikasi lain di port itu (manual atau layanan); hentikan salah satunya. Jangan ubah port ke 8001 |
| Tidak bisa login, "belum ada user login" di log | Tahap 5 |
| Tes Telegram gagal | cek token dan chat id di halaman Setting; pastikan bot sudah dibuka dan chat id benar |
| Alert Telegram Cycle tidak datang | saklar alert di Setting harus menyala; alert hanya kirim kejadian baru, restart tidak mengirim ulang kejadian lama |
| Aplikasi berhenti saat lid ditutup | normal di macOS; lihat Tahap 9 |
