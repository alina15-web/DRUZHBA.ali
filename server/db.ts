import crypto from 'crypto';
import { getDatabase, type DatabaseConnection } from '@netlify/database';
import { CATEGORIES, TARIFFS } from '../src/shared/constants.ts';

/**
 * Thin async layer over Netlify Database (Postgres) that keeps the
 * better-sqlite3 style used across the server: db.prepare(sql).get/all/run.
 * SQL is written with `?` placeholders and translated to `$1..$n`.
 */

type Row = Record<string, unknown>;
interface QueryResult {
  rows: Row[];
  rowCount: number;
}
export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

let conn: DatabaseConnection | null = null;
function connection(): DatabaseConnection {
  if (!conn) conn = getDatabase();
  return conn;
}

// Postgres type ids that drivers return as strings but the app expects as numbers.
const NUMERIC_TYPE_IDS = new Set([20, 1700]); // int8, numeric

function normalize(result: { rows: Row[]; fields?: Array<{ name: string; dataTypeID: number }>; rowCount?: number | null }): QueryResult {
  const numericCols = (result.fields || []).filter((f) => NUMERIC_TYPE_IDS.has(f.dataTypeID)).map((f) => f.name);
  if (numericCols.length) {
    for (const row of result.rows) {
      for (const col of numericCols) {
        if (row[col] !== null && row[col] !== undefined) row[col] = Number(row[col]);
      }
    }
  }
  return { rows: result.rows, rowCount: Number(result.rowCount ?? result.rows.length) };
}

const NOW_ISO_SQL = `to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** Translate the SQLite dialect used in this codebase into Postgres. */
export function translateSql(sql: string): string {
  let idx = 0;
  return sql
    .replace(/datetime\('now'\)/g, NOW_ISO_SQL)
    .replace(/\bLIKE\b/g, 'ILIKE')
    .replace(/\?/g, () => `$${++idx}`);
}

// Tables whose primary key is a serial `id` (INSERT returns it as lastInsertRowid)
const SERIAL_ID_TABLES = new Set([
  'users',
  'shops',
  'listings',
  'conversations',
  'messages',
  'ad_banners',
  'payments',
  'reports',
  'notifications',
]);

function withReturningId(sql: string): string {
  const m = /^\s*INSERT\s+INTO\s+(\w+)/i.exec(sql);
  if (!m || !SERIAL_ID_TABLES.has(m[1].toLowerCase()) || /\bRETURNING\b/i.test(sql)) return sql;
  return `${sql.trimEnd().replace(/;$/, '')} RETURNING id`;
}

async function rawQuery(text: string, params: unknown[]): Promise<QueryResult> {
  const c = connection();
  if (c.driver === 'serverless') {
    const res = (await c.httpClient.query(text, params as never[], { fullResults: true })) as unknown as {
      rows: Row[];
      fields: Array<{ name: string; dataTypeID: number }>;
      rowCount: number;
    };
    return normalize(res);
  }
  const res = await c.pool.query(text, params as never[]);
  return normalize(res as never);
}

function makeStatement(sql: string, exec: (text: string, params: unknown[]) => Promise<QueryResult>) {
  return {
    async get<T = Row>(...params: unknown[]): Promise<T | undefined> {
      const res = await exec(translateSql(sql), params);
      return res.rows[0] as T | undefined;
    },
    async all<T = Row>(...params: unknown[]): Promise<T[]> {
      const res = await exec(translateSql(sql), params);
      return res.rows as T[];
    },
    async run(...params: unknown[]): Promise<RunResult> {
      const res = await exec(translateSql(withReturningId(sql)), params);
      const id = res.rows[0]?.id;
      return { lastInsertRowid: id === undefined ? 0 : Number(id), changes: res.rowCount };
    },
  };
}

/** Run several write statements atomically. */
async function runTransaction(statements: Array<[string, unknown[]]>): Promise<void> {
  const c = connection();
  const prepared = statements.map(([sql, params]) => [translateSql(sql), params] as const);
  if (c.driver === 'serverless') {
    const http = c.httpClient;
    await http.transaction(prepared.map(([text, params]) => http.query(text, params as never[])));
    return;
  }
  const client = await c.pool.connect();
  try {
    await client.query('BEGIN');
    for (const [text, params] of prepared) await client.query(text, params as never[]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export const db = {
  prepare: (sql: string) => makeStatement(sql, rawQuery),
  transaction: runTransaction,
};

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

/**
 * Schema lives in netlify/database/migrations (applied by Netlify on deploy).
 * This only seeds reference data (categories and tariffs), once per cold start.
 * The marketplace itself starts empty: no demo users, listings, shops or banners.
 */
let initPromise: Promise<void> | null = null;
export function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = seedDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

async function seedDatabase(): Promise<void> {
  const catCount = await db.prepare('SELECT COUNT(*) as cnt FROM categories').get<{ cnt: number }>();
  if (!catCount || catCount.cnt === 0) {
    const values = CATEGORIES.map(() => '(?, ?, ?, ?, ?, 1)').join(', ');
    const params = CATEGORIES.flatMap((c, idx) => [c.id, c.ru, c.ky, c.icon, idx + 1]);
    await db
      .prepare(`INSERT INTO categories (id, ru, ky, icon, sort_order, is_active) VALUES ${values} ON CONFLICT (id) DO NOTHING`)
      .run(...params);
  }

  // Seed / sync default tariffs idempotently
  const tariffValues = TARIFFS.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, 1, ?)').join(', ');
  const tariffParams = TARIFFS.flatMap((tf, idx) => [
    tf.id,
    tf.targetType,
    tf.days,
    tf.priceKgs,
    tf.ruTitle,
    tf.kyTitle,
    tf.ruDesc,
    tf.kyDesc,
    tf.sortOrder ?? idx + 1,
  ]);
  await db
    .prepare(
      `INSERT INTO tariffs (id, target_type, days, price_kgs, ru_title, ky_title, ru_desc, ky_desc, is_active, sort_order)
       VALUES ${tariffValues} ON CONFLICT (id) DO NOTHING`
    )
    .run(...tariffParams);
}

export async function createNotification(
  userId: number,
  title: string,
  body: string,
  linkType = 'home',
  linkId: number | null = null
): Promise<void> {
  try {
    await db
      .prepare('INSERT INTO notifications (user_id, title, body, link_type, link_id) VALUES (?, ?, ?, ?, ?)')
      .run(userId, title, body, linkType, linkId);
  } catch {
    // Non-fatal notification insert
  }
}
