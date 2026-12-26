# Halaman Spot: pelacak BTC spot Indodax

Status: Selesai 2026-12-19, commit `5636b71..df79d4c`, merge `c7af24a`. Aktif di lokal sejak 2026-12-19 (17 transaksi dari scanner disalin); VPS sejak 2026-12-26

## Latar belakang

Pemilik repo memegang BTC spot di Indodax. Indodax tidak punya garis harga rata-rata beli (avg buy), tanda beli/jual di chart, atau ringkasan PNL. Fitur ini sudah ada di repo `mexc-ai-setup-scanner` (halaman `/spot`, port 8001): `app/web/spot_routes.py`, `frontend/spot.html`, `frontend/spot.js`, model `SpotTransaction`. Fitur itu disalin ke aplikasi ini.

Keputusan dari pemilik repo (2026-12-19):

- Tampilan ikut gaya aplikasi ini (`app.css`, menu atas, CSP), bukan gaya scanner.
- **BTC saja** (pair BTCIDR). Pemilih pair, chip aset, dan tabel multi-aset tidak disalin.
- 17 transaksi yang sudah dicatat di scanner (14 BUY, 3 SELL, semua BTCIDR, 2026-11-15 sampai 2026-12-19) dipindahkan.

Aplikasi tetap hanya informasi: tidak memasang order dan tidak menyimpan API key Indodax. Transaksi dicatat manual.

## Yang disalin

| Bagian | Di scanner | Di aplikasi ini |
|---|---|---|
| Tabel transaksi | `spot_transactions` (multi-aset) | `spot_transactions` tanpa kolom symbol/base/quote/user_id; waktu disimpan sebagai unix detik UTC seperti tabel lain |
| Harga live | `indodax.com/api/summaries`, cache 15 detik | sama, hanya BTCIDR dan USDTIDR |
| Candle | `indodax.com/tradingview/history_v2`, cache 20 detik | sama, simbol BTCIDR (dan BTCUSDT untuk mode USDT, dengan cadangan BTCIDR ÷ kurs USDT/IDR) |
| Hitungan | avg buy tertimbang, modal aktif, floating PNL, realized PNL | sama, dengan dua koreksi di bawah |
| API | `/api/spot/...` CRUD, summary, chart, export CSV | sama, di belakang login; POST/PUT/DELETE memakai `check_origin` |
| Halaman | KPI, chart, simulasi DCA, ringkasan aset, riwayat, modal catat/edit/hapus | sama tanpa bagian multi-aset; ringkasan aset BTC digabung ke baris meta di atas chart |

### Isi halaman `/spot`

1. **Kartu KPI**: modal aktif, nilai sekarang (dengan kurs USDT/IDR), floating PNL (Rp dan %), realized PNL (dengan total fee), total PNL.
2. **Chart BTCIDR** dari Indodax: timeframe 1m, 15m, 30m, 1H, 4H, 1D, 3D, 1W; mode candle atau line; harga IDR atau USDT. Garis putus-putus avg buy. Lingkaran biru (BUY) dan oranye (SELL) di harga eksekusi pada candle-nya; hover atau klik menampilkan detail transaksi.
3. **Baris meta**: harga live, avg buy, BTC dipegang, floating PNL, jumlah BUY/SELL.
4. **Simulasi DCA**: isi nominal Rp (dan harga, default harga live), tampil avg buy baru dan jumlah BTC setelah beli.
5. **Riwayat transaksi**: filter BUY/SELL, paginasi, tombol edit dan hapus (dengan konfirmasi), export CSV (waktu WIB).
6. **Modal catat/edit**: jenis, waktu (WIB), harga per BTC (tombol "Pakai harga live"), nominal Rp atau jumlah BTC (yang satu dihitung dari yang lain), fee Rp, catatan.

Menu atas jadi **Cycle · Spot · Setting**.

## Koreksi terhadap kode scanner

1. **Fee terhitung dua kali di total PNL.** Scanner menghitung `total PNL = floating + realized − total fee`, padahal fee BUY sudah masuk modal (dan floating PNL) dan fee SELL sudah dipotong dari hasil jual (realized PNL). Di sini: `total PNL = floating + realized`. Total fee tetap ditampilkan sebagai info.
2. **Jual melebihi saldo.** Scanner memotong jumlah jual ke saldo saat menghitung modal yang keluar, tetapi tetap memakai seluruh nominal jual sebagai hasil, sehingga realized PNL bisa salah. Di sini API menolak (422) transaksi baru, edit, atau hapus yang membuat saldo BTC negatif pada titik waktu mana pun.

3. **Persen total PNL** (ditambahkan setelah review): dibagi total pembelian sepanjang waktu (nominal + fee), bukan modal yang masih dipegang. Scanner membagi dengan modal tersisa, sehingga persen bisa melonjak ribuan persen setelah jual sebagian, dan kosong setelah jual habis. Persen floating PNL tetap dibagi modal yang masih dipegang.

Diverifikasi 2026-12-19 dengan 17 transaksi asli: saldo, modal, avg buy (Rp 973.638.552), floating, realized, dan total fee sama persis dengan scanner; total PNL lebih besar Rp 131.514 (sama dengan total fee, sesuai koreksi 1).

## Hal teknis

- Modul baru `bti/spot/`: `indodax.py` (klien HTTP dan cache), `calc.py` (hitungan murni, tanpa I/O), `store.py` (CRUD). Router `bti/web/spot_api.py`.
- Migrasi Alembic `0003`: tabel `spot_transactions`. Uang memakai `Numeric` (harga 4 desimal, jumlah BTC 10 desimal, nominal dan fee 2 desimal).
- Browser hanya bicara ke server sendiri (CSP `connect-src 'self'` tetap). Chart memakai `static/vendor/lightweight-charts` yang sudah ada.
- Skrip sekali jalan `scripts/import_spot_from_scanner.py`: membaca `spot_transactions` dari database scanner (hanya SELECT), menyalin baris BTCIDR, melewati baris yang sudah ada (waktu + jenis + harga + jumlah sama). Default hanya menampilkan rencana; menyalin dengan `--apply`.
- Halaman Cycle dan harga topbar (Binance, USD) tidak berubah.

## Di luar cakupan

Aset selain BTC, impor CSV dari Indodax, API Indodax privat, alert Telegram untuk Spot, tema terang.
