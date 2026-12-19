# Panduan Deploy ke VPS yang Sudah Menjalankan App Lain: BTC Crypto Trade and Investment

Untuk VPS yang **sudah** menjalankan btc-ai-bot (Caddy + MySQL + systemd, port 8000). BTC Crypto Trade and Investment dipasang **berdampingan**, tanpa mengganggu bot lama:

| | Bot lama (sudah ada, jangan disentuh) | BTC Crypto Trade and Investment (baru) |
|---|---|---|
| Alamat | `https://btc.<IP_VPS>.sslip.io` | `https://ti.<IP_VPS>.sslip.io` |
| Port lokal | `127.0.0.1:8000` | `127.0.0.1:8002` |
| Folder | `/opt/btc-ai-bot` | `/opt/btc-trade-investment` |
| User Linux | `btcbot` | `btcti` |
| Service | `btc-ai-bot` | `btc-trade-investment` |
| Database | `btc_ai_bot` / `btc_user` | `btc_trade_investment` / `btc_ti_user` (server MySQL yang sama) |
| Reverse proxy | blok Caddy yang sudah ada | **blok baru ditambahkan** di Caddyfile yang sama |

`<IP_VPS>` adalah IP publik VPS, mis. `203.0.113.10`, sehingga alamat barunya `ti.203.0.113.10.sslip.io`. Subdomain sslip.io otomatis mengarah ke IP yang sama tanpa setting DNS; Caddy mengambil sertifikat HTTPS terpisah untuknya. Aplikasi tidak bisa dipasang di sub-path (`.../ti`) karena halaman memakai path absolut (`/static`, `/api`, `/ws`).

Untuk VPS kosong, pakai [`deploy-vps.md`](deploy-vps.md).

---

## Instruksi untuk AI Agent (Claude CLI di VPS) — baca dulu

**Aturan keras (jangan dilanggar):**

1. **Jangan mengubah apa pun milik bot lama:** folder `/opt/btc-ai-bot`, user `btcbot`, service `btc-ai-bot`, database `btc_ai_bot`, file `.env` bot lama, dan blok Caddy yang sudah ada. Jangan membaca atau mencetak `.env` bot lama.
2. **Jangan menimpa `/etc/caddy/Caddyfile`.** Backup dulu, lalu hanya **menambahkan** blok baru. Selalu `caddy validate` sebelum `reload`. Pakai `reload`, **jangan** `restart`.
3. **Jangan** `apt upgrade` penuh, **jangan** restart MySQL atau Caddy, **jangan** mengubah UFW (port 80/443 sudah terbuka). Pasang paket hanya yang dibutuhkan.
4. **Rahasia:** password DB dibuat acak dan langsung ditulis ke `.env`; jangan dicetak ke terminal atau ke chat. Password login dashboard diketik pemilik sendiri (Tahap 4). Token Telegram diisi pemilik di halaman Setting.
5. Jalankan **Tahap 0** dulu dan laporkan hasilnya ke pemilik. Berhenti dan tanyakan bila ada kondisi "STOP" di Tahap 0.
6. **Jalankan setiap blok kode sebagai satu perintah** (satu panggilan shell): variabel seperti `DB_PW` dan `PW` tidak terbawa ke blok berikutnya. Jangan memakai perintah yang tidak pernah selesai (`journalctl -f`, `tail -f`) atau interaktif (`crontab -e`, `nano`).

**Tanyakan ke pemilik sebelum eksekusi:**

1. Konfirmasi alamat `ti.<IP_VPS>.sslip.io` (atau subdomain lain).
2. Akses clone repo `https://github.com/ichsanmust/btc-crypto-trade-investment` (bila private: deploy key SSH atau token, disiapkan pemilik).
3. Boleh membuat password DB acak (tidak ditampilkan, hanya di `.env`)?
4. Username login dashboard (misalnya `admin`).
5. Bila RAM tersedia kecil (Tahap 0): boleh menambah swap 2 GB?
6. Pasang backup harian database (Tahap 7)?

---

## Tahap 0: Pemeriksaan (read-only)

Tidak mengubah apa pun. Catat hasilnya dan laporkan ke pemilik.

```bash
lsb_release -ds; python3 --version
free -h; df -h /
systemctl is-active btc-ai-bot caddy mysql
sudo ss -ltnp | grep -E ':(8000|8001|8002|3306|80|443)\b'
curl -s -o /dev/null -w "bot lama lokal: %{http_code}\n" http://127.0.0.1:8000/api/health
curl -s -o /dev/null -w "bot lama publik: %{http_code}\n" https://btc.<IP_VPS>.sslip.io/login
sudo cat /etc/caddy/Caddyfile
sudo ufw status
id btcti 2>/dev/null; ls -d /opt/btc-trade-investment 2>/dev/null
sudo mysql -e "SHOW DATABASES LIKE 'btc_trade_investment'; SELECT user,host FROM mysql.user WHERE user='btc_ti_user';"
```

Ganti `<IP_VPS>` dengan IP publik VPS sebelum menjalankan perintah ini.

**STOP dan tanyakan pemilik bila:**

- `python3 --version` < 3.11 (mis. Ubuntu 22.04 bawaan 3.10): usulkan Python 3.12 dari PPA deadsnakes (`sudo add-apt-repository ppa:deadsnakes/ppa && sudo apt install -y python3.12 python3.12-venv`), tunggu persetujuan, lalu pakai `python3.12 -m venv .venv` di Tahap 2. Python sistem jangan diganti (bot lama memakainya).
- Port **8002** sudah dipakai proses lain → pilih port kosong lain (jangan 8000 atau 8001), lalu pakai port itu di `APP_PORT` (Tahap 2) dan di blok Caddy (Tahap 5).
- `btc-ai-bot`, `caddy`, atau `mysql` tidak `active`, atau bot lama tidak menjawab: jangan lanjut; masalah bot lama bukan bagian tugas ini.
- `/etc/caddy/Caddyfile` sudah punya blok `ti.<IP_VPS>.sslip.io`, atau user `btcti` / folder `/opt/btc-trade-investment` / database `btc_trade_investment` sudah ada (instalasi sebelumnya): tanyakan apakah dilanjutkan atau dibersihkan dulu.
- `free -h` kolom *available* < 400 MB: usulkan swap (lihat Lampiran A) dan tunggu persetujuan.
- `sudo mysql` gagal (root MySQL tidak memakai auth socket): minta pemilik menjalankan perintah Tahap 2 sendiri dengan password root MySQL.

---

## Tahap 1: User dan Paket

```bash
sudo adduser --disabled-password --gecos "" btcti
sudo apt install -y git python3-venv python3-pip   # hanya yang belum ada; tanpa apt upgrade
```

---

## Tahap 2: Clone, Virtualenv, Database, `.env`

```bash
sudo mkdir -p /opt/btc-trade-investment && sudo chown btcti:btcti /opt/btc-trade-investment
sudo -u btcti git clone https://github.com/ichsanmust/btc-crypto-trade-investment.git /opt/btc-trade-investment
# Repo private? clone dengan deploy key SSH atau token milik pemilik.
cd /opt/btc-trade-investment
sudo -u btcti python3 -m venv .venv
sudo -u btcti .venv/bin/pip install --upgrade pip
sudo -u btcti .venv/bin/pip install -r requirements.txt
```

Database, user, dan `.env` dalam satu blok. Password dibuat acak, tidak pernah dicetak:

```bash
cd /opt/btc-trade-investment
DB_PW="$(openssl rand -hex 16)"
sudo mysql <<SQL
CREATE DATABASE IF NOT EXISTS btc_trade_investment CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'btc_ti_user'@'127.0.0.1' IDENTIFIED BY '${DB_PW}';
ALTER USER 'btc_ti_user'@'127.0.0.1' IDENTIFIED BY '${DB_PW}';
GRANT ALL PRIVILEGES ON btc_trade_investment.* TO 'btc_ti_user'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
sudo -u btcti cp .env.example .env
sudo -u btcti sed -i \
  -e "s#^DATABASE_URL=.*#DATABASE_URL=mysql+pymysql://btc_ti_user:${DB_PW}@127.0.0.1:3306/btc_trade_investment?charset=utf8mb4#" \
  -e "s#^APP_HOST=.*#APP_HOST=127.0.0.1#" \
  -e "s#^APP_PORT=.*#APP_PORT=8002#" \
  -e "s#^COOKIE_SECURE=.*#COOKIE_SECURE=true#" \
  .env
sudo chmod 600 .env
unset DB_PW
sudo -u btcti .venv/bin/python -m alembic upgrade head
```

Ganti `APP_PORT=8002` bila Tahap 0 memilih port lain. Cek tanpa membuka rahasia:

```bash
sudo grep -oE '^[A-Z_]+=' /opt/btc-trade-investment/.env | tr '\n' ' '; echo
sudo -u btcti .venv/bin/python -c "from sqlalchemy import create_engine, inspect; from bot.config import get_env; print(sorted(inspect(create_engine(get_env().database_url)).get_table_names()))"
```

Telegram tidak diisi di `.env`. Setelah aplikasi jalan, pemilik mengisinya di halaman **Setting** (token bot dan chat id, lalu Tes koneksi).

---

## Tahap 3: Service systemd

```bash
sudo cp /opt/btc-trade-investment/deploy/btc-trade-investment.service /etc/systemd/system/btc-trade-investment.service
sudo systemctl daemon-reload
sudo systemctl enable --now btc-trade-investment
sleep 8
sudo systemctl status btc-trade-investment --no-pager | head -n 12
curl -s http://127.0.0.1:8002/api/health; echo
```

Port diambil dari `APP_PORT` di `.env`, jadi file service tidak perlu diubah. `degraded` di detik-detik awal wajar; ulangi `curl` setelah beberapa detik. Peringatan `belum ada user login` di log normal sampai Tahap 4.

---

## Tahap 4: Akun Login (dijalankan pemilik)

Password diketik secara interaktif dan tidak boleh lewat agent. Pemilik menjalankan sendiri di sesi SSH:

```bash
sudo -u btcti /opt/btc-trade-investment/.venv/bin/python -m bot.cli set-password --username admin
```

Agent cukup mengecek user sudah ada:

```bash
cd /opt/btc-trade-investment && sudo -u btcti .venv/bin/python -c "from sqlalchemy import create_engine, text; from bot.config import get_env; e=create_engine(get_env().database_url); print([r[0] for r in e.connect().execute(text('select username from users'))])"
```

---

## Tahap 5: Tambah Blok Caddy (tanpa mengganggu bot lama)

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date +%F-%H%M)
sudo tee -a /etc/caddy/Caddyfile >/dev/null <<'CADDY'

# BTC Crypto Trade and Investment (info saja) - ditambahkan berdampingan dengan btc-ai-bot
ti.<IP_VPS>.sslip.io {
    encode gzip
    reverse_proxy 127.0.0.1:8002
}
CADDY
sudo caddy validate --config /etc/caddy/Caddyfile
```

Ganti `<IP_VPS>` dengan IP publik VPS sebelum perintah `tee` dijalankan (edit dulu blok di atas, mis. dengan `sed`, atau tulis IP langsung).

Hanya bila `validate` berhasil (`Valid configuration`):

```bash
sudo systemctl reload caddy
```

Bila `validate` gagal: **jangan reload**. Kembalikan backup (`sudo cp /etc/caddy/Caddyfile.bak-<waktu> /etc/caddy/Caddyfile`), lalu laporkan errornya.

Caddy meneruskan header `Host` dan WebSocket (`/ws`) otomatis. Sertifikat subdomain baru bisa butuh beberapa puluh detik: `sudo journalctl -u caddy -n 50 --no-pager`.

---

## Tahap 6: Verifikasi (kedua aplikasi)

```bash
curl -s http://127.0.0.1:8002/api/health; echo
curl -s -o /dev/null -w "aplikasi publik: %{http_code}\n" https://ti.<IP_VPS>.sslip.io/login
curl -s -o /dev/null -w "bot lama lokal: %{http_code}\n" http://127.0.0.1:8000/api/health
curl -s -o /dev/null -w "bot lama publik: %{http_code}\n" https://btc.<IP_VPS>.sslip.io/login
curl -s -o /dev/null -w "binance: %{http_code}\n" https://data-api.binance.vision/api/v3/ping
sudo journalctl -u btc-trade-investment -n 50 --no-pager
free -h
```

Harus: health aplikasi `"status":"ok"` dengan `db` = true; alamat publik `200`; **status bot lama sama seperti di Tahap 0**. Pemilik lalu membuka `https://ti.<IP_VPS>.sslip.io`, login, dan memastikan header menampilkan **Feed live**, halaman **Cycle** terbuka (start pertama butuh 1–2 menit untuk data 2017), dan di **Setting**, Tes koneksi Telegram berhasil (bila token sudah diisi).

---

## Tahap 7: Update dari Git

```bash
cd /opt/btc-trade-investment
sudo -u btcti git pull
sudo -u btcti .venv/bin/pip install -r requirements.txt
sudo systemctl restart btc-trade-investment
curl -s http://127.0.0.1:8002/api/health; echo
```

Migrasi database jalan otomatis saat aplikasi start. Hanya service `btc-trade-investment` yang direstart; bot lama tidak terpengaruh.

---

## Tahap 8: Backup Harian Database (opsional)

Terpisah dari backup bot lama (folder, file kredensial, dan baris cron sendiri). File kredensial memakai password dari `.env` tanpa mencetaknya:

```bash
sudo mkdir -p /opt/backups/btc-trade-investment
PW="$(sudo grep '^DATABASE_URL=' /opt/btc-trade-investment/.env | sed -E 's#.*://[^:]+:([^@]+)@.*#\1#')"
sudo bash -c "umask 077; printf '[client]\nhost=127.0.0.1\nuser=btc_ti_user\npassword=%s\n' '$PW' > /root/.btc-ti-backup.cnf"
unset PW
```

Tambahkan **satu baris baru** di crontab root secara non-interaktif; baris backup bot lama tetap utuh:

```bash
LINE='30 3 * * * bash -o pipefail -c '"'"'mysqldump --defaults-extra-file=/root/.btc-ti-backup.cnf --single-transaction btc_trade_investment | gzip > /opt/backups/btc-trade-investment/btc_$(date +\%F).sql.gz && find /opt/backups/btc-trade-investment -name "*.sql.gz" -mtime +14 -delete'"'"''
( sudo crontab -l 2>/dev/null | grep -v 'btc_trade_investment' ; echo "$LINE" ) | sudo crontab -
sudo crontab -l
```

Jam 03:30 (setengah jam setelah backup bot lama jam 03:00), simpan 14 hari.

---

## Rollback (melepas BTC Crypto Trade and Investment tanpa menyentuh bot lama)

```bash
sudo systemctl disable --now btc-trade-investment
sudo rm /etc/systemd/system/btc-trade-investment.service && sudo systemctl daemon-reload
# hapus blok "ti.<IP_VPS>.sslip.io { ... }" dari Caddyfile (atau kembalikan backup Tahap 5), lalu:
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

Menghapus database `btc_trade_investment`, user `btc_ti_user`, folder `/opt/btc-trade-investment`, atau user Linux `btcti` bersifat permanen: **hanya atas perintah eksplisit pemilik**.

---

## Lampiran A: Swap 2 GB (hanya dengan persetujuan pemilik)

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

Lewati bila `swapon --show` sudah menampilkan swap.

---

## Troubleshooting

| Gejala | Penyebab | Solusi |
|---|---|---|
| `caddy validate` gagal setelah menambah blok | salah ketik di blok baru | kembalikan backup Caddyfile, perbaiki, validate lagi; jangan reload sebelum valid |
| Bot lama ikut tidak bisa diakses | Caddyfile rusak / Caddy di-restart | kembalikan backup Caddyfile, `sudo systemctl reload caddy`; cek `journalctl -u caddy` |
| `502 Bad Gateway` di alamat aplikasi | aplikasi tidak jalan / port beda dengan blok Caddy | `systemctl status btc-trade-investment`; samakan `APP_PORT` di `.env` dengan `reverse_proxy` |
| `address already in use` di log | port 8002 dipakai proses lain | pilih port lain (bukan 8000/8001) di `.env` dan blok Caddy, restart aplikasi, reload Caddy |
| Sertifikat subdomain tidak terbit | IP di nama sslip.io salah | pastikan `ti.<IP_VPS>.sslip.io` memakai IP publik VPS yang benar |
| Login / Setting dibalas 403 | dibuka lewat alamat lain (IP langsung) | selalu buka lewat `https://ti.<IP_VPS>.sslip.io` |
| Login berhasil lalu keluar lagi | akses lewat HTTP dengan `COOKIE_SECURE=true` | akses lewat HTTPS |
| `Access denied for user 'btc_ti_user'` | password `.env` tidak sama dengan MySQL | ulangi blok database Tahap 2 (password baru, `.env` ditulis ulang), restart aplikasi |
| Harga tidak bergerak / chart Cycle kosong | `data-api.binance.vision` tidak bisa diakses dari VPS | `curl -sI https://data-api.binance.vision/api/v3/ping`; chart Cycle juga terisi bertahap 1–2 menit saat start pertama |
| Server melambat / OOM | RAM habis untuk dua aplikasi + MySQL | `free -h`; tambah swap (Lampiran A) atau naikkan RAM VPS |
