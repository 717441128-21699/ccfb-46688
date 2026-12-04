import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(path.join(dataDir, 'tour.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS venues (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  proscenium_width REAL NOT NULL,  -- 台口宽度(米)
  stage_depth REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS shows (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS equipment (
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,      -- lighting / audio / scenery / props / rigging
  dept TEXT NOT NULL,          -- 灯光 / 音响 / 舞美
  owned_qty INTEGER NOT NULL,  -- 团里拥有的总数量(箱/件)
  weight_kg REAL NOT NULL,
  length_m REAL NOT NULL,      -- 装车占用: 沿车厢长度方向(米); 布景片为幅宽
  width_m REAL NOT NULL,
  height_m REAL NOT NULL,
  is_long INTEGER NOT NULL DEFAULT 0,  -- 长件(吊杆/布景片), 靠车厢一侧放平
  is_flat INTEGER NOT NULL DEFAULT 0,  -- 布景片: 灯具箱不能压在上面
  use_order INTEGER NOT NULL DEFAULT 5 -- 到下一站装台时的使用顺序, 1=最先使用
);

CREATE TABLE IF NOT EXISTS show_equipment (
  show_id INTEGER NOT NULL REFERENCES shows(id),
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  qty INTEGER NOT NULL,
  PRIMARY KEY (show_id, equipment_id)
);

CREATE TABLE IF NOT EXISTS stops (
  id INTEGER PRIMARY KEY,
  seq INTEGER NOT NULL,
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  show_id INTEGER NOT NULL REFERENCES shows(id),
  performance_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned'  -- planned / listed / planned_ok / departed
);

CREATE TABLE IF NOT EXISTS stop_items (
  id INTEGER PRIMARY KEY,
  stop_id INTEGER NOT NULL REFERENCES stops(id),
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  box_no INTEGER NOT NULL,          -- 第几箱(逐箱确认)
  dept TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'generated',  -- generated / carried(沿用上站实带)
  confirmed_by TEXT,
  confirmed_at TEXT,
  UNIQUE (stop_id, equipment_id, box_no)
);

CREATE TABLE IF NOT EXISTS list_notes (
  id INTEGER PRIMARY KEY,
  stop_id INTEGER NOT NULL REFERENCES stops(id),
  kind TEXT NOT NULL,  -- carried / added / removed / excluded_proscenium / damaged_out / stock_short
  text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS damages (
  id INTEGER PRIMARY KEY,
  stop_id INTEGER NOT NULL REFERENCES stops(id),
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  qty INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS load_plans (
  id INTEGER PRIMARY KEY,
  stop_id INTEGER UNIQUE NOT NULL REFERENCES stops(id),
  status TEXT NOT NULL,            -- running / done / failed
  progress INTEGER NOT NULL DEFAULT 0,
  message TEXT,
  result_json TEXT,
  updated_at TEXT
);
`);

export function now(): string {
  return new Date().toISOString();
}
