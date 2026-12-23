-- spot_target_jual
-- revision: 0005
-- Catatan migrasi Alembic; dijalankan lewat Alembic, bukan dengan mengimpor file ini.

-- Running upgrade 0004 -> 0005

ALTER TABLE spot_transactions ADD COLUMN target_idr NUMERIC(24, 4);

ALTER TABLE spot_transactions ADD COLUMN target_hit_ts BIGINT;

UPDATE alembic_version SET version_num='0005' WHERE alembic_version.version_num = '0004';
