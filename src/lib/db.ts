import mysql, { type Pool, type RowDataPacket } from "mysql2/promise";
import { config } from "./config";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS jobs (
    id CHAR(36) NOT NULL PRIMARY KEY,
    prompt TEXT NOT NULL,
    mode VARCHAR(16) NOT NULL,
    provider VARCHAR(16) NOT NULL,
    model VARCHAR(64) NOT NULL,
    quality VARCHAR(16) NOT NULL,
    params JSON NOT NULL,
    status VARCHAR(16) NOT NULL,
    error TEXT NULL,
    input_tokens INT NOT NULL DEFAULT 0,
    output_tokens INT NOT NULL DEFAULT 0,
    rev INT NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    started_at DATETIME(3) NULL,
    finished_at DATETIME(3) NULL,
    KEY idx_jobs_created (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS job_steps (
    job_id CHAR(36) NOT NULL,
    face VARCHAR(8) NOT NULL,
    stage TINYINT UNSIGNED NOT NULL,
    paint_order TINYINT UNSIGNED NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    attempts INT NOT NULL DEFAULT 0,
    width INT NOT NULL,
    height INT NOT NULL,
    bounds JSON NOT NULL,
    context JSON NULL,
    context_fraction FLOAT NULL,
    prompt TEXT NULL,
    revised_prompt TEXT NULL,
    input_tokens INT NULL,
    output_tokens INT NULL,
    error TEXT NULL,
    started_at DATETIME(3) NULL,
    finished_at DATETIME(3) NULL,
    PRIMARY KEY (job_id, face),
    CONSTRAINT fk_steps_job FOREIGN KEY (job_id) REFERENCES jobs (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS job_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    job_id CHAR(36) NOT NULL,
    ts DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    level VARCHAR(8) NOT NULL,
    message VARCHAR(2000) NOT NULL,
    KEY idx_events_job (job_id, id),
    CONSTRAINT fk_events_job FOREIGN KEY (job_id) REFERENCES jobs (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS settings (
    name VARCHAR(64) NOT NULL PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

/** Columns added after the first schema; MySQL has no ADD COLUMN IF NOT EXISTS. */
const COLUMNS: [table: string, column: string, ddl: string][] = [
  ["jobs", "scene", "JSON NULL"],
  ["jobs", "llm_input_tokens", "INT NOT NULL DEFAULT 0"],
  ["jobs", "llm_output_tokens", "INT NOT NULL DEFAULT 0"],
  ["job_steps", "checks", "JSON NULL"],
  ["jobs", "featured", "TINYINT(1) NOT NULL DEFAULT 0"],
];

const g = globalThis as unknown as { __skyboxPool?: Pool };

export function db(): Pool {
  if (!g.__skyboxPool) {
    g.__skyboxPool = mysql.createPool({
      uri: config().databaseUrl,
      connectionLimit: 10,
      timezone: "Z",
      supportBigNumbers: true,
    });
  }
  return g.__skyboxPool;
}

/** Create tables, retrying while MySQL is still starting. */
export async function migrate(attempts = 30): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      for (const sql of SCHEMA) await db().query(sql);
      for (const [table, column, ddl] of COLUMNS) {
        const [rows] = await db().query<RowDataPacket[]>(
          "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
          [table, column],
        );
        if (!rows.length) await db().query(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
      }
      return;
    } catch (err) {
      if (i >= attempts) throw err;
      console.warn(`[db] not ready (${(err as Error).message}); retry ${i}/${attempts}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
