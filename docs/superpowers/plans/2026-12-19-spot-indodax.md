# Plan: halaman Spot (BTC spot Indodax)

Status: Selesai 2026-12-19, commit `5636b71..df79d4c`, merge `c7af24a`. Aktif di lokal sejak 2026-12-19 (17 transaksi dari scanner disalin); VPS sejak 2026-12-26

Spec: [specs/2026-12-19-spot-indodax.md](../specs/2026-12-19-spot-indodax.md). Sumber yang disalin: `../mexc-ai-setup-scanner/app/web/spot_routes.py`, `frontend/spot.html`, `frontend/spot.js`, `app/models.py` (`SpotTransaction`), `app/schemas.py` (`Spot*`), `tests/test_spot_api.py`.

Semua di branch `feat/spot`. Setiap task diakhiri `.venv/bin/pytest` hijau dan satu commit.

## Task 1: model dan migrasi `spot_transactions`

Tingkat: gampang · Model: haiku

- `bti/models.py`: kelas `SpotTransaction` (id, side BUY|SELL, executed_ts BigInteger unix UTC, price_idr Numeric(24,4), quantity Numeric(24,10), total_idr Numeric(24,2), fee_idr Numeric(20,2) default 0, exchange String(32) default INDODAX, notes Text null, created_ts, updated_ts; index executed_ts).
- `migrations/versions/0003_spot_transactions.py` (revises 0002), downgrade drop table.
- Test: `tests/test_migrations.py` ikut mengecek tabel baru.

## Task 2: hitungan avg buy dan PNL

Tingkat: sulit · Model: opus

- `bti/spot/calc.py`: `summarize(rows, live_idr, usdt_idr)` → dataclass ringkasan (held_qty, cost_basis, avg_buy_idr, avg_buy_usdt, current_value, floating PNL Rp dan %, realized PNL, total bought/sold/fee, jumlah BUY/SELL, total PNL = floating + realized). Rumus sama dengan `compute_spot_asset_summaries` di scanner, dengan koreksi fee dari spec.
- `check_ledger(rows)` → error bila saldo BTC negatif di titik waktu mana pun (urut executed_ts, lalu id).
- Test: kasus beli saja, beli-jual sebagian, jual habis lalu beli lagi (modal reset), fee beli dan jual, tanpa harga live, jual melebihi saldo, plus angka 17 transaksi asli dibandingkan dengan hasil scanner (selisih hanya di total PNL sebesar total fee).

## Task 3: klien Indodax

Tingkat: sedang · Model: sonnet

- `bti/spot/indodax.py`: `ticker()` → (btc_idr, usdt_idr) dari `/api/summaries`, cache 15 detik; `candles(symbol, tf, days=None)` dari `/tradingview/history_v2`, cache 20 detik, tf dan lookback sama dengan scanner; turunan BTCUSDT dari BTCIDR ÷ kurs bila kosong. Gagal jaringan → data cache terakhir atau kosong, tanpa exception ke API.
- Test dengan `httpx.MockTransport`.

## Task 4: API `/api/spot`

Tingkat: sedang · Model: sonnet

- `bti/spot/store.py` CRUD; `bti/web/spot_api.py`: `GET /transactions?side=`, `POST /transactions`, `PUT /transactions/{id}`, `DELETE /transactions/{id}`, `GET /summary`, `GET /chart?tf=&quote=IDR|USDT&days=`, `GET /transactions/export.csv`. Semua `require_user`; POST/PUT/DELETE juga `check_origin`. Nominal atau jumlah: salah satu wajib, yang lain dihitung. Setiap perubahan dicek `check_ledger` → 422 dengan pesan Bahasa Indonesia.
- Daftarkan router di `bti/web/app.py`, halaman `/spot` di `PAGES`.
- Test: salin skenario dari `tests/test_spot_api.py` scanner yang masih relevan, plus 401 tanpa login, 403 origin salah, 422 jual melebihi saldo, CSV ber-BOM dengan waktu WIB.

## Task 5: halaman `/spot`

Tingkat: sedang · Model: sonnet

- `bti/web/static/spot.html`, `spot.js` (ES module, memakai `el`, formatter, `PALETTE`, dan helper REST dari `shell.js`), gaya tambahan di `app.css` dengan token yang ada. Tab Spot di `TABS` `shell.js`.
- Isi sesuai spec bagian "Isi halaman": KPI, chart (tf, candle/line, IDR/USDT, garis avg buy, lingkaran BUY/SELL dengan tooltip hover/klik), baris meta, simulasi DCA, riwayat dengan filter dan paginasi, modal catat/edit/hapus, export CSV.
- Tanpa script inline dan tanpa CDN (CSP). Tampilan HP ikut pola halaman Cycle.
- Test: `tests/test_web.py` (halaman di belakang login, tab Spot ada), `tests/test_ui_style.py` bila ada aturan warna.
- Cek di browser lokal: tambah, edit, hapus transaksi; chart dan lingkaran muncul; tampilan HP.

## Task 6: pindahkan transaksi dari scanner

Tingkat: sedang · Model: sonnet

- `scripts/import_spot_from_scanner.py --source-url <url scanner> [--apply]`: SELECT baris BTCIDR, konversi waktu naive UTC → unix, lewati duplikat, jalankan `check_ledger` sebelum menyimpan. Tanpa `--apply` hanya mencetak rencana.
- Test dengan dua database SQLite.
- Jalankan ke database lokal setelah pemilik repo oke; cocokkan avg buy dan saldo dengan halaman scanner.

## Task 7: dokumen

Tingkat: gampang · Model: haiku

- `docs/CHANGELOG.md` (Fitur), `README.md` (isi aplikasi, tabel baru), status spec dan plan di sini dan di `docs/superpowers/README.md`.

## Urutan

Task 1 → 2 dan 3 (boleh bersamaan) → 4 → 5 dan 6 (boleh bersamaan) → 7. Task 2 dikerjakan langsung di sesi utama (Opus) dengan review terpisah `opus`.
