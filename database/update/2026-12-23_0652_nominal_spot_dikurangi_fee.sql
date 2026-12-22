-- nominal_spot_dikurangi_fee
-- Hanya INSERT/UPDATE/DELETE. Dijalankan sekali dalam satu transaksi.

-- Nominal transaksi Spot disimpan setelah dikurangi fee. Sebelumnya = harga x jumlah BTC tanpa fee.
-- Hanya transaksi yang dicatat dengan aturan lama: sebelum 2026-12-23 07:00 WIB dan nominalnya masih lebih
-- dekat ke nilai sebelum fee. Jumlah BTC transaksi BUY dikoreksi di file berikutnya.
UPDATE spot_transactions
SET total_idr = total_idr - fee_idr, updated_ts = UNIX_TIMESTAMP()
WHERE fee_idr > 0 AND created_ts < 1797984000
  AND ABS(total_idr - price_idr * quantity) < ABS(total_idr + fee_idr - price_idr * quantity);
