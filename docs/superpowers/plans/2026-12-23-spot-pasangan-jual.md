# Spot Pasangan Jual Implementation Plan

Status: Selesai 2026-12-23, commit `f792e56..b6b166a`; merge `1c0a295`. Aktif di lokal sejak 2026-12-23; VPS sejak 2026-12-26

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** SELL bisa dipasangkan ke BUY tertentu, dan profit terhadap BUY itu tampil di halaman Spot.

**Architecture:** Hitungan murni di `bti/spot/calc.py`; penyimpanan memvalidasi seluruh ledger sebelum menyimpan; API menempelkan hasil ke tiap transaksi dan ringkasan.

**Tech Stack:** Python, SQLAlchemy, Alembic, FastAPI, JS tanpa framework.

**Spec:** [`specs/2026-12-23-spot-pasangan-jual.md`](../specs/2026-12-23-spot-pasangan-jual.md)

## Global Constraints
- Angka lama (realized, avg, floating, total) tidak berubah.
- Repo publik: transaksi pribadi tidak ditulis di dokumen atau test.

## Review Focus
- Edit SELL tanpa mengirim pasangan: pasangan lama tetap.
- SELL diubah jadi BUY: pasangan dihapus.
- Edit atau hapus BUY yang dipasangkan: ditolak bila pasangannya jadi tidak sah.
- SELL baru yang waktunya disisipkan sebelum SELL lain dan menghabiskan BUY yang sama: ditolak.
- Filter riwayat SELL saja: profit pasangan tetap benar.

### Task 1: Hitungan pasangan
Tingkat: sulit · Model: opus

**Files:** `bti/spot/calc.py`, `tests/test_spot_calc.py`

**Interfaces:** Produces `pair_ids(tx) -> list[int]`, `match_pairs(rows, strict=False) -> Pairs(sells: dict[int, dict], left: dict[int, float])`, `PairError`; `Summary.pair_profit_idr|pair_profit_pct|pair_count|pair_win_count`.

- [x] Test: pasangan pas, sebagian, beberapa BUY, BUY dijual bertahap, tanpa pasangan, pasangan tidak sah
- [x] Implementasi, test lulus, commit

### Task 2: Kolom, penyimpanan, API
Tingkat: sedang · Model: sonnet

**Files:** `migrations/versions/0004_spot_pair_buy_ids.py`, `database/update/`, `bti/models.py`, `bti/spot/store.py`, `bti/web/spot_api.py`, `tests/test_spot_api.py`

**Interfaces:** Body `pair_buy_ids: list[int] | None` (None = tidak berubah, [] = kosongkan). Output tiap transaksi: `pair_buy_ids`, `pair` (SELL), `pair_left` (BUY).

- [x] Test Review Focus lewat API, implementasi, test lulus, commit

### Task 3: Halaman Spot
Tingkat: sedang · Model: sonnet

**Files:** `bti/web/static/spot.js`, `bti/web/static/app.css`, `tests/test_spot_page.py`

- [x] Kartu, kolom ID dan profit, pilihan BUY di form, tooltip chart
- [x] Cek di browser (desktop dan HP), pytest, commit

### Task 4: Catatan
Tingkat: gampang · Model: haiku

- [x] Changelog, status spec dan plan
