-- spot_rencana_dca
-- revision: 0006
-- Catatan migrasi Alembic; dijalankan lewat Alembic, bukan dengan mengimpor file ini.

-- Running upgrade 0005 -> 0006

CREATE TABLE spot_plan_levels (
    id INTEGER NOT NULL AUTO_INCREMENT, 
    price_idr NUMERIC(24, 4) NOT NULL, 
    amount_idr NUMERIC(24, 2) NOT NULL, 
    hit_ts BIGINT, 
    PRIMARY KEY (id)
);

ALTER TABLE spot_transactions ADD COLUMN plan_level_id INTEGER;

UPDATE alembic_version SET version_num='0006' WHERE alembic_version.version_num = '0005';
