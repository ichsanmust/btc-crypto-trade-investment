# Panduan Deploy ke VPS yang Sudah Menjalankan App Lain: BTC Crypto Trade and Investment

Untuk VPS yang **sudah** menjalankan btc-ai-bot (Caddy + MySQL + systemd, port 8001). BTC Crypto Trade and Investment dipasang **berdampingan**, tanpa mengganggu bot lama:

| | Bot lama (sudah ada, jangan disentuh) | BTC Crypto Trade and Investment (baru) |
|---|---|---|
| Alamat | `https://btc-ai-bot.<IP_VPS>.sslip.io` (Cashflow, bila ada, di alamat utama `https://<IP_VPS>.sslip.io`) | `https://btc-trade-investment.<IP_VPS>.sslip.io` |
| Port lokal | `127.0.0.1:8001` | `127.0.0.1:8002` |
| Folder | `/opt/btc-ai-bot` | `/opt/btc-trade-investment` |
| User Linux | `btcbot` | `btcti` |
| Service | `btc-ai-bot` | `btc-trade-investment` |
| Database | `btc_ai_bot` / `btc_user` | `btc_trade_investment` / `btc_ti_user` (server MySQL yang sama) |
| Reverse proxy | blok Caddy yang sudah ada | **blok baru ditambahkan** di Caddyfile yang sama |

`<IP_VPS>` adalah IP publik VPS, mis. `203.0.113.10`, sehingga alamat barunya `btc-trade-investment.203.0.113.10.sslip.io`. Subdomain sslip.io otomatis mengarah ke IP yang sama tanpa setting DNS; Caddy mengambil sertifikat HTTPS terpisah untuknya. Aplikasi tidak bisa dipasang di sub-path (`.../btc-trade-investment`) karena halaman memakai path absolut (`/static`, `/api`, `/ws`).

Untuk VPS kosong, pakai [`deploy-vps.md`](deploy-vps.md).

---

## Peta aplikasi di VPS: saling melindungi

Tiga aplikasi berbagi satu VPS. Bagian ini sama di ketiga repo.

| App | Port | Folder | User Linux | Service | Database |
|---|---|---|---|---|---|
| BTC AI Bot | 8001 | `/opt/btc-ai-bot` | `btcbot` | `btc-ai-bot` | `btc_ai_bot` |
| BTC Crypto Trade and Investment | 8002 | `/opt/btc-trade-investment` | `btcti` | `btc-trade-investment` | `btc_trade_investment` |
| Cashflow | 8003 | `/opt/cashflow` | `cashflow` | `cashflow` | `cashflow` |

Aturan saat memasang, meng-update, atau melepas salah satunya:

1. Kerjakan hanya milik app itu. Folder, user, service, database, `.env`, kunci enkripsi, blok Caddy, baris cron, dan backup dua app lain tidak diubah dan tidak dibaca.
2. Restart hanya service app itu. MySQL dan Caddy dipakai bersama: jangan di-restart; Caddy cukup `reload` setelah `validate` berhasil.
3. Jangan mengembalikan backup Caddyfile lama bila sesudahnya ada blok app lain yang ditambahkan, karena blok itu ikut hilang. Hapus atau perbaiki blok app ini saja.
4. Jalankan **cek kesehatan semua app** di bawah sebelum dan sesudah pekerjaan, lalu bandingkan.

```bash
for s in btc-ai-bot btc-trade-investment cashflow; do
  if ! systemctl cat "$s" >/dev/null 2>&1; then echo "$s: tidak terpasang"; continue; fi
  pid="$(systemctl show -p MainPID --value "$s")"
  port="$(sudo ss -ltnp | grep "pid=$pid," | grep -oE '127\.0\.0\.1:[0-9]+' | head -1 | cut -d: -f2)"
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "http://127.0.0.1:${port:-0}/api/health")"
  echo "$s: $(systemctl is-active "$s"), port ${port:--}, health $code"
done
```

- `tidak terpasang` itu wajar, bukan masalah.
- **STOP sebelum mulai** bila app lain terpasang tetapi tidak `active` atau health-nya bukan `200`. Laporkan ke pemilik; memperbaikinya bukan bagian tugas ini.
- **STOP sesudahnya** bila app lain yang tadinya sehat berubah. Laporkan ke pemilik dan jangan melanjutkan.

---

## Instruksi untuk AI Agent (Claude CLI di VPS) — baca dulu

**Aturan keras (jangan dilanggar):**

1. **Jangan mengubah apa pun milik bot lama:** folder `/opt/btc-ai-bot`, user `btcbot`, service `btc-ai-bot`, database `btc_ai_bot`, file `.env` bot lama, dan blok Caddy yang sudah ada. Jangan membaca atau mencetak `.env` bot lama. Hal yang sama berlaku untuk Cashflow bila terpasang (lihat Peta aplikasi di atas).
2. **Jangan menimpa `/etc/caddy/Caddyfile`.** Backup dulu, lalu hanya **menambahkan** blok baru. Selalu `caddy validate` sebelum `reload`. Pakai `reload`, **jangan** `restart`.
3. **Jangan** `apt upgrade` penuh, **jangan** restart MySQL atau Caddy, **jangan** mengubah UFW (port 80/443 sudah terbuka). Pasang paket hanya yang dibutuhkan.
4. **Rahasia:** password DB dibuat acak dan langsung ditulis ke `.env`; jangan dicetak ke terminal atau ke chat. Password login dashboard diketik pemilik sendiri (Tahap 4). Token Telegram diisi pemilik di halaman Setting.
5. Jalankan **Tahap 0** dulu dan laporkan hasilnya ke pemilik. Berhenti dan tanyakan bila ada kondisi "STOP" di Tahap 0.
6. **Jalankan setiap blok kode sebagai satu perintah** (satu panggilan shell): variabel seperti `DB_PW` dan `PW` tidak terbawa ke blok berikutnya. Jangan memakai perintah yang tidak pernah selesai (`journalctl -f`, `tail -f`) atau interaktif (`crontab -e`, `nano`).

**Tanyakan ke pemilik sebelum eksekusi:**

1. Konfirmasi alamat `btc-trade-investment.<IP_VPS>.sslip.io` (atau subdomain lain).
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
sudo ss -ltnp | grep -E ':(8001|8002|3306|80|443)\b'
BOT_PORT="$(sudo ss -ltnp | grep "pid=$(systemctl show -p MainPID --value btc-ai-bot)," | grep -oE '127\.0\.0\.1:[0-9]+' | head -1 | cut -d: -f2)"
curl -s -o /dev/null -w "bot lama lokal (port ${BOT_PORT}): %{http_code}\n" "http://127.0.0.1:${BOT_PORT}/api/health"
curl -s -o /dev/null -w "bot lama publik: %{http_code}\n" https://btc-ai-bot.<IP_VPS>.sslip.io/login
sudo cat /etc/caddy/Caddyfile
sudo ufw status
curl -s -o /dev/null -w "data-api.binance.vision: %{http_code}\n" --max-time 8 https://data-api.binance.vision/api/v3/ping || echo "data-api.binance.vision: GAGAL"
curl -s -o /dev/null -w "indodax.com: %{http_code}\n" --max-time 8 https://indodax.com/api/summaries || echo "indodax.com: GAGAL"
curl -s -o /dev/null -w "api.telegram.org: %{http_code}\n" --max-time 8 https://api.telegram.org || echo "api.telegram.org: GAGAL"
id btcti 2>/dev/null; ls -d /opt/btc-trade-investment 2>/dev/null
sudo mysql -e "SHOW DATABASES LIKE 'btc_trade_investment'; SELECT user,host FROM mysql.user WHERE user='btc_ti_user';"
```

Ganti `<IP_VPS>` dengan IP publik VPS sebelum menjalankan perintah ini, dan alamat publik bot lama sesuai yang tertulis di Caddyfile (di sini dan di Tahap 6).

Jalankan juga **cek kesehatan semua app** dari [Peta aplikasi di VPS](#peta-aplikasi-di-vps-saling-melindungi) dan simpan hasilnya untuk dibandingkan di Tahap 6.

**STOP dan tanyakan pemilik bila:**

- App lain di peta terpasang tetapi tidak sehat.
- `python3 --version` < 3.11 (mis. Ubuntu 22.04 bawaan 3.10): usulkan Python 3.12 dari PPA deadsnakes (`sudo add-apt-repository ppa:deadsnakes/ppa && sudo apt install -y python3.12 python3.12-venv`), tunggu persetujuan, lalu pakai `python3.12 -m venv .venv` di Tahap 2. Python sistem jangan diganti (bot lama memakainya).
- Port **8002** sudah dipakai proses lain → pilih port kosong lain (jangan 8001), lalu pakai port itu di `APP_PORT` (Tahap 2) dan di blok Caddy (Tahap 5).
- `btc-ai-bot`, `caddy`, atau `mysql` tidak `active`, atau bot lama tidak menjawab: jangan lanjut; masalah bot lama bukan bagian tugas ini.
- `/etc/caddy/Caddyfile` sudah punya blok `btc-trade-investment.<IP_VPS>.sslip.io`, atau user `btcti` / folder `/opt/btc-trade-investment` / database `btc_trade_investment` sudah ada (instalasi sebelumnya): tanyakan apakah dilanjutkan atau dibersihkan dulu.
- `data-api.binance.vision` atau `indodax.com` bukan 200: harga, chart Cycle, atau halaman Spot tidak terisi (Indodax bisa memblokir IP datacenter). Laporkan ke pemilik. Pemasangan boleh lanjut. Kalau diblokir, alamatnya bisa diganti di Setting → Telegram dan data → Alamat data Binance dan Indodax, langsung berlaku tanpa restart.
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
sudo install -m 600 -o btcti -g btcti .env.example .env
sudo -u btcti sed -i -f - .env <<SED
s#^DATABASE_URL=.*#DATABASE_URL=mysql+pymysql://btc_ti_user:${DB_PW}@127.0.0.1:3306/btc_trade_investment?charset=utf8mb4#
s#^APP_HOST=.*#APP_HOST=127.0.0.1#
s#^APP_PORT=.*#APP_PORT=8002#
s#^COOKIE_SECURE=.*#COOKIE_SECURE=true#
SED
unset DB_PW
```

Ganti `APP_PORT=8002` bila Tahap 0 memilih port lain.

### Isi database: impor dari Mac, atau mulai kosong

Tanyakan pemilik. **Impor hanya untuk pemasangan pertama ke database kosong**: file dump memuat `DROP TABLE`, jadi mengimpornya ke database yang sudah dipakai menghapus data di VPS.

Pemilik mengirim file dari Mac (file ini berisi rahasia dan sengaja tidak ada di git):

```bash
scp "database/init/<waktu>_full.sql.gz" <user_ssh>@<IP_VPS>:btcti_full.sql.gz
```

Agent mengimpor di VPS. Blok ini berhenti sendiri bila database tidak kosong:

```bash
FILE="$HOME/btcti_full.sql.gz"
chmod 600 "$FILE"
N="$(sudo mysql -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='btc_trade_investment'")"
if [ "$N" != "0" ]; then echo "STOP: database berisi $N tabel, impor dibatalkan"
elif ! gunzip -t "$FILE"; then echo "STOP: file rusak"
elif (set -o pipefail; gunzip -c "$FILE" | sudo mysql btc_trade_investment); then echo "impor OK"
else echo "STOP: impor gagal"; fi
```

Lalu, baik impor maupun mulai kosong, jalankan migrasi dan update database:

```bash
cd /opt/btc-trade-investment
sudo -u btcti .venv/bin/python -m alembic upgrade head
sudo -u btcti .venv/bin/python scripts/db.py apply
```

Setelah impor: akun login sama dengan di Mac (tahap Akun Login dilewati), dan token Telegram ikut terbawa. Pemilik mematikan saklar alert Cycle di aplikasi Mac supaya alert tidak terkirim dua kali. Setelah pemilik memastikan datanya benar, hapus `~/btcti_full.sql.gz` di VPS.

Cek tanpa membuka rahasia:

```bash
sudo grep -oE '^[A-Z_]+=' /opt/btc-trade-investment/.env | tr '\n' ' '; echo
cd /opt/btc-trade-investment && sudo -u btcti .venv/bin/python -c "from sqlalchemy import create_engine, inspect; from bti.config import get_env; print(sorted(inspect(create_engine(get_env().database_url)).get_table_names()))"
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
cd /opt/btc-trade-investment && sudo -u btcti .venv/bin/python -m bti.cli set-password --username admin
```

Agent cukup mengecek user sudah ada:

```bash
cd /opt/btc-trade-investment && sudo -u btcti .venv/bin/python -c "from sqlalchemy import create_engine, text; from bti.config import get_env; e=create_engine(get_env().database_url); print([r[0] for r in e.connect().execute(text('select username from users'))])"
```

---

## Tahap 5: Tambah Blok Caddy (tanpa mengganggu bot lama)

Ganti `203.0.113.10` di baris pertama dengan IP publik VPS:

```bash
IP_VPS=203.0.113.10
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date +%F-%H%M)
sudo tee -a /etc/caddy/Caddyfile >/dev/null <<CADDY

# BTC Crypto Trade and Investment (info saja) - ditambahkan berdampingan dengan btc-ai-bot
btc-trade-investment.${IP_VPS}.sslip.io {
    encode gzip
    request_body {
        max_size 1MB
    }
    reverse_proxy 127.0.0.1:8002
}
CADDY
sudo caddy validate --config /etc/caddy/Caddyfile
```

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
curl -s -o /dev/null -w "aplikasi publik: %{http_code}\n" https://btc-trade-investment.<IP_VPS>.sslip.io/login
BOT_PORT="$(sudo ss -ltnp | grep "pid=$(systemctl show -p MainPID --value btc-ai-bot)," | grep -oE '127\.0\.0\.1:[0-9]+' | head -1 | cut -d: -f2)"
curl -s -o /dev/null -w "bot lama lokal (port ${BOT_PORT}): %{http_code}\n" "http://127.0.0.1:${BOT_PORT}/api/health"
curl -s -o /dev/null -w "bot lama publik: %{http_code}\n" https://btc-ai-bot.<IP_VPS>.sslip.io/login
curl -s -o /dev/null -w "binance: %{http_code}\n" https://data-api.binance.vision/api/v3/ping
sudo journalctl -u btc-trade-investment -n 50 --no-pager
free -h
```

Harus: health aplikasi `"status":"ok"` dengan `db` = true; alamat publik `200`; **status bot lama sama seperti di Tahap 0**. Ulangi juga **cek kesehatan semua app** dari [Peta aplikasi di VPS](#peta-aplikasi-di-vps-saling-melindungi); hasil app lain harus sama seperti di Tahap 0. Pemilik lalu membuka `https://btc-trade-investment.<IP_VPS>.sslip.io`, login, dan memastikan header menampilkan **Feed live**, halaman **Cycle** terbuka (start pertama butuh 1–2 menit untuk data 2017), dan di **Setting**, Tes koneksi Telegram berhasil (bila token sudah diisi).

---

## Tahap 7: Update dari Git

```bash
(
set -e   # berhenti di perintah pertama yang gagal
cd /opt/btc-trade-investment
sudo -u btcti git status --short        # harus kosong
sudo -u btcti git rev-parse --short HEAD   # catat: versi untuk rollback
sudo -u btcti .venv/bin/python scripts/db.py backup --full-only --out data/backups
sudo -u btcti git pull --ff-only
sudo -u btcti .venv/bin/pip install -r requirements.txt
sudo -u btcti .venv/bin/python scripts/db.py status
sudo -u btcti .venv/bin/python scripts/db.py apply
sudo systemctl restart btc-trade-investment
sleep 8; curl -s http://127.0.0.1:8002/api/health; echo
)
```

Blok ini berhenti sendiri di perintah pertama yang gagal. Bila hasil health tidak muncul di akhir, update belum selesai: laporkan pesan terakhirnya dan jangan melanjutkan. `db.py apply` menjalankan file baru di `database/update/` (lihat [`database/README.md`](../database/README.md)); migrasi yang belum jalan juga otomatis dijalankan saat aplikasi start. Prompt siap pakai untuk agent: [`prompt-agent-vps.md`](prompt-agent-vps.md).

Hanya service `btc-trade-investment` yang direstart. Sebelum dan sesudah update, jalankan **cek kesehatan semua app** dari [Peta aplikasi di VPS](#peta-aplikasi-di-vps-saling-melindungi); hasil dua app lain harus sama.

---

## Tahap 8: Backup Harian Database (opsional)

Terpisah dari backup bot lama (folder, file kredensial, dan baris cron sendiri). File kredensial memakai password dari `.env` tanpa mencetaknya:

```bash
sudo install -d -m 700 /opt/backups/btc-trade-investment
sudo bash -c 'umask 077; PW="$(grep "^DATABASE_URL=" /opt/btc-trade-investment/.env | sed -E "s#.*://[^:]+:([^@]+)@.*#\1#")"; printf "[client]\nhost=127.0.0.1\nuser=btc_ti_user\npassword=%s\n" "$PW" > /root/.btc-ti-backup.cnf'
```

Tambahkan **satu baris baru** di crontab root secara non-interaktif; baris backup bot lama tetap utuh:

```bash
LINE='30 3 * * * bash -o pipefail -c '"'"'umask 077; mysqldump --defaults-extra-file=/root/.btc-ti-backup.cnf --single-transaction --no-tablespaces btc_trade_investment | gzip > /opt/backups/btc-trade-investment/btc_$(date +\%F).sql.gz && find /opt/backups/btc-trade-investment -name "*.sql.gz" -mtime +14 -delete'"'"''
( sudo crontab -l 2>/dev/null | grep -v 'btc_trade_investment' ; echo "$LINE" ) | sudo crontab -
sudo crontab -l
```

Jam 03:30 (setengah jam setelah backup bot lama jam 03:00), simpan 14 hari.

---

## Rollback (melepas BTC Crypto Trade and Investment tanpa menyentuh bot lama)

```bash
sudo systemctl disable --now btc-trade-investment
sudo rm /etc/systemd/system/btc-trade-investment.service && sudo systemctl daemon-reload
# hapus blok "btc-trade-investment.<IP_VPS>.sslip.io { ... }" dari Caddyfile saja (jangan kembalikan backup lama: blok app lain bisa ikut hilang), lalu:
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

Menghapus database `btc_trade_investment`, user `btc_ti_user`, folder `/opt/btc-trade-investment`, atau user Linux `btcti` bersifat permanen: **hanya atas perintah eksplisit pemilik**.

Sebelum dan sesudah rollback, jalankan **cek kesehatan semua app** dari [Peta aplikasi di VPS](#peta-aplikasi-di-vps-saling-melindungi).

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
| `address already in use` di log | port 8002 dipakai proses lain | pilih port lain (bukan 8001) di `.env` dan blok Caddy, restart aplikasi, reload Caddy |
| Sertifikat subdomain tidak terbit | IP di nama sslip.io salah | pastikan `btc-trade-investment.<IP_VPS>.sslip.io` memakai IP publik VPS yang benar |
| Login / Setting dibalas 403 | dibuka lewat alamat lain (IP langsung) | selalu buka lewat `https://btc-trade-investment.<IP_VPS>.sslip.io` |
| Login berhasil lalu keluar lagi | akses lewat HTTP dengan `COOKIE_SECURE=true` | akses lewat HTTPS |
| `Access denied for user 'btc_ti_user'` | password `.env` tidak sama dengan MySQL | ulangi blok database Tahap 2 (password baru, `.env` ditulis ulang), restart aplikasi |
| Harga tidak bergerak / chart Cycle kosong | `data-api.binance.vision` tidak bisa diakses dari VPS | `curl -sI https://data-api.binance.vision/api/v3/ping`; chart Cycle juga terisi bertahap 1–2 menit saat start pertama |
| Server melambat / OOM | RAM habis untuk dua aplikasi + MySQL | `free -h`; tambah swap (Lampiran A) atau naikkan RAM VPS |
