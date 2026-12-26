# Hardening keamanan hasil audit 2026-12-19

Status: Aktif di lokal sejak 2026-12-19 18:36 (commit `ea5771b`, migrasi 0002 jalan di MySQL lokal); VPS sejak 2026-12-26

## Gejala dan bukti

Audit keamanan seluruh aplikasi pada 2026-12-19. Tidak ada celah kritis, tetapi ada enam kekurangan:

1. `.gitignore` hanya berisi `.env`. File `.env.sqlite.bak` (berisi `DATABASE_URL`) muncul sebagai untracked di `git status`, sehingga `git add .` akan ikut meng-commit-nya.
2. Respons tidak membawa header keamanan (CSP, `X-Frame-Options`, HSTS, `nosniff`, `Referrer-Policy`). Akibatnya halaman Setting bisa dibingkai situs lain (clickjacking).
3. Kunci login hanya per akun (5 kali gagal, kunci 5 menit) dan `failed_count` tidak pernah berkurang. Satu orang dari satu IP bisa terus mengunci pemilik akun, dan kegagalan lama tetap dihitung berhari-hari kemudian.
4. `/api/password` tidak membatasi tebakan password lama.
5. `requirements.txt` tanpa versi tetap, dan `pytest` ikut terpasang di VPS.
6. Unit systemd hanya memakai `NoNewPrivileges` dan `PrivateTmp`. Folder `data/` di Mac bisa dibaca semua user (izin 755/644).

## Akar masalah

Belum ada lapisan pertahanan di level HTTP, dan pembatasan login hanya dirancang per akun. Sisanya adalah konfigurasi awal yang belum diperketat.

## Perbaikan

- `.gitignore`: tambah `.env.*` dengan pengecualian `!.env.example`.
- `bot/web/app.py`: middleware ASGI `SecurityHeaders` untuk semua respons HTTP:
  - CSP `script-src 'self'`, `frame-ancestors 'none'`, `connect-src` ke host sendiri (termasuk ws/wss);
  - `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy`, `COOP`;
  - HSTS hanya bila `COOKIE_SECURE=true`.

  Gaya inline (`style-src 'unsafe-inline'`) tetap diizinkan karena library chart dan JS halaman Cycle memakai atribut style. Script inline di `login.html` dipindah ke `bot/web/static/login.js`.
- `bot/auth.py`: tambah `IpLimiter`, penghitung kegagalan per IP di memori. Setelah 4 kali gagal, IP itu ditolak dengan 429 sebelum PBKDF2 dijalankan, sampai 5 menit sejak kegagalan terakhir. Kegagalan akun kini kedaluwarsa setelah 5 menit tanpa kegagalan (kolom baru `users.last_failed_ts`, migrasi `0002`). Karena batas IP (4) lebih kecil dari batas akun (5) dan jendela waktunya sama, satu IP saja tidak bisa mengunci akun. Kunci akun tetap ada untuk serangan dari banyak IP.
- `bot/auth.py` dan `bot/web/api.py`: `/api/login` dan `/api/password` memakai limiter itu. Pengecekan IP dan pencatatan gagalnya berjalan di dalam `_LOGIN_LOCK` yang sama dengan PBKDF2, sehingga request paralel dari satu IP tidak bisa lolos bersamaan (temuan reviewer). Login yang berhasil menghapus hitungan IP. IPv6 dikelompokkan per /64.
- `requirements.txt` kini memakai versi tetap (`==`). Ada file baru `requirements-dev.txt` (pytest). `scripts/local.sh venv` dan `docs/deploy-local.md` memasang file dev.
- `deploy/btc-trade-investment.service`: tambah `ProtectSystem=strict`, `ProtectHome`, `PrivateDevices`, `Protect*`/`Restrict*`, dan `UMask=0077`.
- `scripts/local.sh install`: `chmod 700 data`.

## Dampak

- Login: dari satu IP, percobaan ke-5 dalam 5 menit dijawab 429 ("terlalu banyak percobaan gagal dari alamat ini"). Halaman login menampilkan pesan kunci 5 menit yang sudah ada.
- Hitungan IP hilang saat aplikasi restart (sengaja; kunci akun di database tetap).
- Di Mac lokal semua request datang dari 127.0.0.1, jadi pemilik sendiri bisa terkena batas IP setelah 4 kali salah ketik.
- Unit systemd belum diuji di VPS. Bila service gagal start setelah update, lihat `journalctl -u btc-trade-investment`. Opsi yang paling mungkin perlu dilonggarkan adalah `ProtectSystem=strict`, bila ada path yang perlu ditulis di luar `data/`.

## Verifikasi

- `.venv/bin/pytest`: 128 test lolos (12 test baru: header, HSTS, sanitasi host di CSP, login tanpa script inline, limiter IP, satu IP tidak bisa mengunci akun baik berurutan maupun 8 request paralel, kegagalan kedaluwarsa, ganti password ikut limiter, pengelompokan IPv6 /64).
- Review terpisah (opus): menemukan celah request paralel yang sudah diperbaiki di atas. Tidak ada temuan lain yang memblokir.
- Migrasi `0002`: downgrade ke `0001` lalu upgrade lagi berhasil di SQLite.
- Browser lokal (salinan app di port 8012, DB sementara): halaman Login, Cycle, dan Setting tampil sama dengan `main`, chart dan WebSocket jalan, dan tidak ada pelanggaran CSP di console.

## Rollback

`git revert <hash>` saja **tidak cukup** bila aplikasi sudah start dengan kode ini, karena migrasi `0002` sudah jalan dan kode lama menolak start ("Can't locate revision identified by '0002'"). Urutannya:

```bash
.venv/bin/alembic downgrade 0001
git revert <hash>
```

Lalu restart aplikasi.

## Pelajaran

- Batas per IP harus lebih kecil dari batas per akun, dengan jendela waktu yang sama. Kalau tidak, batas akun justru jadi alat untuk mengunci pemilik.
- Halaman HTML tanpa `Cache-Control` bisa diambil dari cache browser beserta CSP lamanya. Saat menguji perubahan header, muat ulang tanpa cache.
