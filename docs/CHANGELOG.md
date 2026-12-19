# Changelog

Ringkasan semua perubahan aplikasi, terbaru di atas. Satu baris per perubahan; detail ada di file yang ditautkan.

- **Bug fix**: detail lengkap (gejala, akar masalah, perbaikan, dampak, rollback) di [`docs/superpowers/fixes/`](superpowers/fixes/).
- **Fitur besar**: desain dan rencananya di [`docs/superpowers/specs/`](superpowers/specs/) dan [`plans/`](superpowers/plans/).
- Status semuanya ada di [`docs/superpowers/README.md`](superpowers/README.md).

## Cara menulis entri

Setiap tanggal punya kelompok **Perbaikan bug**, **Fitur**, dan **Dokumen** (yang kosong tidak ditulis). Format satu baris:

```
- `<hash>` <apa yang berubah, dari sisi perilaku aplikasi>. Detail: <link>. Deploy: <belum | lokal sejak ... | VPS sejak ...>
```

- Kolom Deploy hanya untuk perubahan kode, dan diperbarui saat perubahan aktif di lokal atau VPS.
- Rollback perubahan apa pun: `git revert <hash>`, lalu restart aplikasi.

Mencari kapan suatu file berubah:

```bash
git log --oneline -- bot/cycle/detect.py
```

---

## 2026-12-19

### Fitur
- `(commit ini)` Nama aplikasi jadi **BTC Crypto Trade and Investment** (judul halaman, topbar, login, pesan tes Telegram, dokumen); di HP topbar memakai "BTC CT&I". Folder, database, dan nama service tetap `btc-trade-investment`. Deploy: lokal sejak 2026-12-19
- `210e870` Aplikasi baru **BTC Trade and Investment**: salinan fitur Cycle dari btc-ai-bot (halaman Cycle, login, Setting dengan Telegram di database, harga topbar dari Binance, database sendiri, port 8002). Deploy: lokal sejak 2026-12-19

### Dokumen
- `CLAUDE.md`, panduan deploy (lokal, VPS baru, VPS yang sudah menjalankan app lain), contoh service systemd dan Caddyfile, `README.md`, serta tabel status di `docs/superpowers/README.md` untuk aplikasi baru ini.
