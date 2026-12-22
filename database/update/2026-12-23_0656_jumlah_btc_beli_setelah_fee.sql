-- jumlah_btc_beli_setelah_fee
-- Hanya INSERT/UPDATE/DELETE. Dijalankan sekali dalam satu transaksi.

-- Jumlah BTC transaksi BUY = BTC yang diterima di Indodax (fee beli dipotong dari BTC), yaitu nominal
-- setelah fee dibagi harga. Sebelumnya disimpan sebelum fee. Jalan setelah nominal_spot_dikurangi_fee.
-- Hanya BUY yang jumlahnya masih lebih dekat ke nilai sebelum fee yang diubah.
-- CAST: pembagian DECIMAL di MySQL hanya menambah 4 desimal, tidak cukup untuk 10 desimal BTC.
UPDATE spot_transactions
SET quantity = ROUND(CAST(total_idr AS DECIMAL(40, 16)) / price_idr, 10), updated_ts = UNIX_TIMESTAMP()
WHERE side = 'BUY' AND fee_idr > 0
  AND ABS(price_idr * quantity - total_idr - fee_idr) < ABS(price_idr * quantity - total_idr);
