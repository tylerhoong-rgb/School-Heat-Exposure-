PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS schools(
 school_id TEXT PRIMARY KEY, name TEXT NOT NULL, county TEXT, district TEXT,
 latitude REAL, longitude REAL, soc TEXT, status TEXT, coordinate_status TEXT,
 directory_sha256 TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assets(
 asset_id INTEGER PRIMARY KEY, source TEXT NOT NULL, variable TEXT NOT NULL CHECK(variable IN ('tmin','tmax')),
 date TEXT NOT NULL, url TEXT NOT NULL, sha256 TEXT NOT NULL, retrieved_utc TEXT NOT NULL,
 units TEXT NOT NULL, crs TEXT NOT NULL, resolution_x REAL, resolution_y REAL,
 provider_status TEXT NOT NULL, UNIQUE(source,variable,date,sha256)
);
CREATE TABLE IF NOT EXISTS observations(
 school_id TEXT REFERENCES schools(school_id), asset_id INTEGER REFERENCES assets(asset_id),
 temperature_c REAL, quality TEXT NOT NULL, grid_row INTEGER, grid_col INTEGER,
 PRIMARY KEY(school_id,asset_id)
);
CREATE VIEW IF NOT EXISTS latest_observations AS
 SELECT * FROM (
 SELECT o.*,a.source,a.variable,a.date,a.provider_status,
 ROW_NUMBER() OVER(PARTITION BY o.school_id,a.source,a.variable,a.date ORDER BY a.asset_id DESC) AS revision_rank
 FROM observations o JOIN assets a USING(asset_id)
 ) WHERE revision_rank=1;
CREATE VIEW IF NOT EXISTS daily_temperature AS
 SELECT school_id,source,date,
 MAX(CASE WHEN variable='tmax' THEN temperature_c END) AS tmax_c,
 MAX(CASE WHEN variable='tmin' THEN temperature_c END) AS tmin_c
 FROM latest_observations GROUP BY school_id,source,date;
CREATE INDEX IF NOT EXISTS assets_dates ON assets(source,date);
