# Spot Bantu Keputusan Implementation Plan

Status: Selesai 2026-12-23 (`6b38011..24d345a`), di `main` (merge `c29866b`), aktif di lokal setelah app di-restart; VPS sejak 2026-12-26

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** BUY terbuka dengan alert target, info siklus di Spot, rencana DCA, dan 4-year low lewat Setting.

**Architecture:** Hitungan murni terpisah dari I/O; satu loop `SpotAlerts` (30 detik) untuk target dan level; info siklus dari `CycleService`.

**Tech Stack:** Python, SQLAlchemy, Alembic, FastAPI, JS tanpa framework.

**Spec:** [`specs/2026-12-23-spot-bantu-keputusan.md`](../specs/2026-12-23-spot-bantu-keputusan.md)

## Global Constraints
- Realized, avg buy, dan total PNL tidak berubah. Repo publik: tanpa transaksi pribadi.
- Tiap task di branch sendiri, bertumpuk: task berikutnya bercabang dari task sebelumnya.

## Review Focus
- Telegram gagal: alert dicoba lagi, tidak hilang.
- Target diganti saat pengiriman berlangsung: target baru tetap aktif.
- BUY habis terjual: tidak ada alert.
- Harga Indodax tidak tersedia: tidak ada alert, tabel tetap tampil.
- 4-year low tanggal 29-31: jendela bulan tidak error.

### Task 1: BUY terbuka dan alert target (branch `feat/spot-buy-terbuka`)
Tingkat: sulit · Model: opus
**Files:** `bti/spot/lots.py`, `bti/spot/alerts.py`, `bti/spot/store.py`, `bti/web/spot_api.py`, migrasi `0005`, `spot.js`, `settings.js`
- [x] Test hitungan, alert sekali, coba ulang, API; implementasi; commit

### Task 2: Info siklus di Spot (branch `feat/spot-info-siklus`)
Tingkat: sulit · Model: opus
**Files:** `bti/cycle/dayinfo.py`, `bti/cycle/service.py`, `bti/web/spot_api.py`, `spot.js`
- [x] Test hari siklus tanpa melihat masa depan; implementasi; commit

### Task 3: Rencana DCA (branch `feat/spot-rencana-dca`)
Tingkat: sulit · Model: opus
**Files:** `bti/spot/plan.py`, `bti/spot/alerts.py`, `bti/web/spot_api.py`, migrasi `0006`, `spot.js`
- [x] Test sisa dana, level terisi, alert level; implementasi; commit

### Task 4: 4-year low lewat Setting (branch `feat/cycle-input-4-year-low`)
Tingkat: sulit · Model: opus
**Files:** `bti/cycle/detect.py`, `bti/cycle/fouryear.py`, `bti/cycle/service.py`, `bti/cycle/alerts.py`, `bti/web/api.py`, `settings.js`, `cycle.js`
- [x] Test validasi, fase, pengingat; implementasi; commit
