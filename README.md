# BTC Crypto Trade and Investment

Aplikasi web kecil untuk memantau siklus BTC: halaman **Cycle** dengan chart BTC sejak 2017 (W/D/4H/1H), DCL dan WCL, siklus 4 tahunan, sinyal swing long/short, zona waspada, kalkulator leverage dan ukuran posisi, serta bagian **Panduan**. Opsional, alert sinyal dikirim ke Telegram.

**Ini hanya informasi, bukan saran investasi.** Aplikasi tidak membuka posisi, tidak memasang order, dan tidak menyimpan API key bursa. Angka leverage dan ukuran posisi adalah contoh hitungan.

Turunan dari btc-ai-bot (paper trading), dengan bagian AI, trading engine, dan paper broker dihapus.

## Isi aplikasi

- Login (username dan password, cookie `btcti_session`).
- Halaman **Cycle** (`/cycle`, juga dibuka dari `/`): chart, kartu fase, DCL, WCL, sinyal, dan kalkulator.
- Halaman **Spot** (`/spot`): pelacak BTC spot Indodax yang dicatat manual: harga rata-rata beli (avg buy), modal, floating dan realized PNL, chart BTCIDR dari Indodax dengan garis avg buy dan tanda beli/jual, BUY yang masih terbuka dengan target jual, posisi siklus BTC, rencana DCA dengan sisa dana, simulasi DCA, riwayat transaksi, dan export CSV. Tidak memasang order dan tidak memakai API key Indodax.
- Halaman **Setting** (`/settings`): ganti password, token dan chat id Telegram, saklar alert Cycle dan alert Spot ke Telegram, dan input 4-year low.
- Harga BTC di topbar dari Binance (`data-api.binance.vision`, data publik).
- Database sendiri: tabel `settings`, `bot_state`, `users`, `user_sessions`, `market_candles`, `spot_transactions`, `spot_plan_levels`.

## Mulai cepat (lokal)

Butuh Python 3.11+ dan MySQL 8. Aplikasi hanya berjalan dengan MySQL.

```bash
# 1. Virtualenv dan dependensi
scripts/local.sh venv

# 2. File .env (hanya DATABASE_URL, APP_HOST, APP_PORT, COOKIE_SECURE)
scripts/local.sh env

# 3. Database MySQL dan migrasi (meminta password root MySQL)
scripts/local.sh db

# 4. Akun login: pilih salah satu
.venv/bin/python -m bti.cli set-password --username admin
#   atau akun tes lokal (lihat scripts/seed_dev.py)
.venv/bin/python scripts/seed_dev.py

# 5. Jalankan
.venv/bin/python -m bti
```

Buka **http://127.0.0.1:8002**, login, lalu lihat halaman Cycle. Saat start pertama, data harian dari 2017 diambil dari Binance dan butuh 1–2 menit.

Telegram tidak diisi di `.env`: isi token bot dan chat id di halaman **Setting**, lalu tekan **Tes koneksi**.

`DATABASE_URL` di `.env` wajib diisi dengan URL MySQL (`mysql+pymysql://...`, contoh di `.env.example`). Tanpa itu, atau dengan URL database lain, aplikasi berhenti saat start dengan pesan yang menjelaskan isinya.

## Memindahkan transaksi Spot dari scanner

Transaksi BTCIDR yang sudah dicatat di mexc-ai-setup-scanner bisa disalin sekali ke database aplikasi ini (database scanner hanya dibaca):

```bash
.venv/bin/python scripts/import_spot_from_scanner.py          # lihat rencana
.venv/bin/python scripts/import_spot_from_scanner.py --apply  # salin
```

## Deploy

- Lokal di macOS (manual atau layanan launchd): [`docs/deploy-local.md`](docs/deploy-local.md)
- VPS baru (kosong, MySQL, Caddy, HTTPS via sslip.io, systemd): [`docs/deploy-vps.md`](docs/deploy-vps.md)
- VPS yang sudah menjalankan app lain (misalnya btc-ai-bot): [`docs/deploy-vps-existing.md`](docs/deploy-vps-existing.md)
- Prompt siap pakai untuk Claude CLI di VPS (deploy pertama dan update rutin): [`docs/prompt-agent-vps.md`](docs/prompt-agent-vps.md)
- Backup awal dan update database bertanggal: [`database/README.md`](database/README.md)

Contoh file: [`deploy/btc-trade-investment.service`](deploy/btc-trade-investment.service) dan [`deploy/Caddyfile.example`](deploy/Caddyfile.example).

Port 8002 adalah port default aplikasi ini. Jangan memakai port 8001 atau 8003 (dipakai btc-ai-bot dan MEXC AI Setup Scanner).

## Test

```bash
.venv/bin/pytest
```

## Dokumentasi pengembangan

- Aturan kerja (branch, changelog, model per task): [`CLAUDE.md`](CLAUDE.md)
- Riwayat perubahan: [`docs/CHANGELOG.md`](docs/CHANGELOG.md)
- Spec, plan, dan catatan bug fix: [`docs/superpowers/README.md`](docs/superpowers/README.md)
