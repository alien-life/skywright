import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { config } from "./config";

/**
 * One SQLite file next to the images (<data dir>/skybox.db). No database server to install,
 * start or wait for: the app is one process and one folder.
 *
 * Timestamps are ISO-8601 UTC strings, which sort correctly as text. JSON is stored as text.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT NOT NULL PRIMARY KEY,
  prompt TEXT NOT NULL,
  mode TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  quality TEXT NOT NULL,
  params TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  llm_input_tokens INTEGER NOT NULL DEFAULT 0,
  llm_output_tokens INTEGER NOT NULL DEFAULT 0,
  scene TEXT,
  featured INTEGER NOT NULL DEFAULT 0,
  roblox_assets TEXT,
  rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_created ON jobs (created_at);

CREATE TABLE IF NOT EXISTS job_steps (
  job_id TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  face TEXT NOT NULL,
  stage INTEGER NOT NULL,
  paint_order INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bounds TEXT NOT NULL,
  context TEXT,
  context_fraction REAL,
  prompt TEXT,
  revised_prompt TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  error TEXT,
  checks TEXT,
  started_at TEXT,
  finished_at TEXT,
  PRIMARY KEY (job_id, face)
);

CREATE TABLE IF NOT EXISTS job_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  ts TEXT NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_job ON job_events (job_id, id);

CREATE TABLE IF NOT EXISTS settings (
  name TEXT NOT NULL PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

/** Columns added after a release went out; SQLite has no ADD COLUMN IF NOT EXISTS. */
const COLUMNS: [table: string, column: string, ddl: string][] = [["jobs", "roblox_assets", "TEXT"]];

const g = globalThis as unknown as { __skyboxDb?: Database.Database };

export function dbFile(): string {
  return path.resolve(config().dataDir, "skybox.db");
}

export function db(): Database.Database {
  if (!g.__skyboxDb) {
    mkdirSync(path.dirname(dbFile()), { recursive: true });
    const d = new Database(dbFile());
    d.pragma("journal_mode = WAL"); // readers don't block the job runner's writes
    d.pragma("foreign_keys = ON");
    d.pragma("busy_timeout = 5000");
    g.__skyboxDb = d;
  }
  return g.__skyboxDb;
}

/** Create or update the tables. */
export function migrate(): void {
  db().exec(SCHEMA);
  for (const [table, column, ddl] of COLUMNS) {
    const has = (db().pragma(`table_info(${table})`) as { name: string }[]).some((c) => c.name === column);
    if (!has) db().exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}

export const nowIso = () => new Date().toISOString();
