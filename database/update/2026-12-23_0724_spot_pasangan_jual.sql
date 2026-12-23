-- spot_pasangan_jual
-- revision: 0004
-- Catatan migrasi Alembic; dijalankan lewat Alembic, bukan dengan mengimpor file ini.

-- Running upgrade 0003 -> 0004

ALTER TABLE spot_transactions ADD COLUMN pair_buy_ids VARCHAR(255);

UPDATE alembic_version SET version_num='0004' WHERE alembic_version.version_num = '0003';
