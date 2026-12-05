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
 * This only seeds reference data and demo content, once per cold start.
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

  const userCountRow = await db.prepare('SELECT COUNT(*) as cnt FROM users').get<{ cnt: number }>();
  if (!userCountRow || userCountRow.cnt === 0) {
    // Guard against two cold-started instances seeding at the same time
    const claim = await db
      .prepare("INSERT INTO app_settings (key, value) VALUES ('demo_seeded', '1') ON CONFLICT (key) DO NOTHING")
      .run();
    if (claim.changes > 0) await seedInitialMarketplace();
  }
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

async function seedInitialMarketplace(): Promise<void> {
  // Demo accounts get a hash that can never match, so nobody can sign in as them
  const demoPass = '!demo-account';

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, phone, whatsapp, password_hash, role, region)
    VALUES (?, ?, ?, ?, ?, 'user', ?)
  `);

  const u1 = (await insertUser.run('Азамат Токтогулов', 'azamat@druzhba.kg', '+996555120400', '996555120400', demoPass, 'bishkek')).lastInsertRowid;
  const u2 = (await insertUser.run('Элитный Дом Бишкек', 'elitdom@druzhba.kg', '+996700880900', '996700880900', demoPass, 'bishkek')).lastInsertRowid;
  const u3 = (await insertUser.run('Бекболот Кочкорбаев', 'bekbolot@druzhba.kg', '+996772345600', '996772345600', demoPass, 'naryn')).lastInsertRowid;
  const u4 = (await insertUser.run('Tumar Digital Group', 'tumar@druzhba.kg', '+996500450111', '996500450111', demoPass, 'osh_city')).lastInsertRowid;

  const future30 = new Date(Date.now() + 30 * 86400_000).toISOString();
  const future14 = new Date(Date.now() + 14 * 86400_000).toISOString();
  const future7 = new Date(Date.now() + 7 * 86400_000).toISOString();

  const insertShop = db.prepare(`
    INSERT INTO shops (owner_id, slug, name, description, category, region, phone, whatsapp, banner_url, is_verified, pro_until, views)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);

  const s1 = (
    await insertShop.run(
      u1,
      'ala-too-motors',
      'Ala-Too Motors',
      'Официальный шоурум внедорожников и премиальных кроссоверов в Бишкеке. Трейд-ин, подбор и автолизинг.',
      'cars',
      'bishkek',
      '+996555120400',
      '996555120400',
      '/src/assets/images/listing_car_lexus_1796377807514.jpg',
      future30,
      840
    )
  ).lastInsertRowid;

  const s2 = (
    await insertShop.run(
      u2,
      'ordo-residence',
      'Ordo Residence Development',
      'Премиальная недвижимость и коммерческие площади класса A в Бишкеке и Оше напрямую от застройщика.',
      'real_estate',
      'bishkek',
      '+996700880900',
      '996700880900',
      '/src/assets/images/listing_apartment_bishkek_1796377807837.jpg',
      future30,
      1120
    )
  ).lastInsertRowid;

  const s3 = (
    await insertShop.run(
      u4,
      'tumar-digital',
      'Tumar Digital Studio',
      'Техника Apple, корпоративное оснащение офисов и рекламный продакшн с доставкой по всему Кыргызстану.',
      'electronics',
      'osh_city',
      '+996500450111',
      '996500450111',
      '/src/assets/images/listing_electronics_macbook_1796377807294.jpg',
      future30,
      690
    )
  ).lastInsertRowid;

  const insertListing = db.prepare(`
    INSERT INTO listings (
      user_id, shop_id, title, description, price, currency, category, region,
      images_json, phone, whatsapp, instagram_url, website_url, duration_days, expires_at,
      is_vip, vip_until, is_promoted, promoted_until,
      is_highlighted, highlighted_until, is_home_featured, home_featured_until, status, views, clicks
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 30, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `);

  await insertListing.run(
    u1,
    s1,
    'Genesis GV80 3.5T AWD 2023 · Белый перламутр',
    'Идеальное состояние, полный привод, панорамная крыша, кожаный салон Nappa, растаможен в КР. Возможен лизинг и трейд-ин через Ala-Too Motors.',
    5450000,
    'KGS',
    'cars',
    'bishkek',
    JSON.stringify(['/src/assets/images/listing_car_lexus_1796377807514.jpg']),
    '+996555120400',
    '996555120400',
    'https://instagram.com/alatoomotors.kg',
    'https://druzhba.kg',
    future30,
    1,
    future30,
    1,
    future7,
    1,
    future7,
    1,
    future14,
    418,
    64
  );

  await insertListing.run(
    u2,
    s2,
    'Пентхаус 148 м² с панорамным видом на Ала-Тоо · Южная магистраль',
    'Дизайнерский ремонт, потолки 3.4 м, тёплые полы, итальянская мебель, закрытая охраняемая территория и 2 паркинг-места.',
    18900000,
    'KGS',
    'real_estate',
    'bishkek',
    JSON.stringify(['/src/assets/images/listing_apartment_bishkek_1796377807837.jpg']),
    '+996700880900',
    '996700880900',
    'https://instagram.com/ordoresidence.kg',
    '',
    future30,
    1,
    future30,
    0,
    null,
    1,
    future7,
    1,
    future14,
    362,
    51
  );

  await insertListing.run(
    u3,
    null,
    'Племенные кыргызские скакуны (2 головы, 4 года)',
    'Здоровые ухоженные лошади, выращенные на высокогорных жайлоо Нарынской области. Подходят для кок-бору, верховых прогулок и разведения.',
    280000,
    'KGS',
    'livestock',
    'naryn',
    JSON.stringify(['/src/assets/images/listing_livestock_horses_1796377807614.jpg']),
    '+996772345600',
    '996772345600',
    '',
    '',
    future30,
    1,
    future7,
    1,
    future7,
    0,
    null,
    1,
    future14,
    295,
    39
  );

  await insertListing.run(
    u4,
    s3,
    'MacBook Pro 16 M3 Pro + iPhone 16 Pro Max · Корпоративные поставки',
    'Новые запечатанные устройства с официальной гарантией. Доставка по г. Ош за 1 час, отправка в Бишкек и все регионы Кыргызстана.',
    215000,
    'KGS',
    'electronics',
    'osh_city',
    JSON.stringify(['/src/assets/images/listing_electronics_macbook_1796377807294.jpg']),
    '+996500450111',
    '996500450111',
    'https://instagram.com/tumardigital.osh',
    '',
    future30,
    0,
    null,
    1,
    future7,
    1,
    future7,
    0,
    null,
    204,
    28
  );

  await insertListing.run(
    u2,
    s2,
    'Коммерческое помещение 210 м² в деловом центре · Чүй / Советская',
    'Первая линия, витражные окна, отдельный вход, подходит под шоурум, клинику, банк или флагманский офис.',
    24500000,
    'KGS',
    'real_estate',
    'chui',
    JSON.stringify(['/src/assets/images/promo_banner_business_1796377808018.jpg']),
    '+996700880900',
    '996700880900',
    '',
    '',
    future30,
    0,
    null,
    0,
    null,
    0,
    null,
    0,
    null,
    151,
    19
  );

  await insertListing.run(
    u3,
    null,
    'Мёд высокогорный эспарцетовый (бренд «Ала-Тоо Бал», опт и розница)',
    'Собственная пасека в экологически чистом ущелье Иссык-Кульской области. Поставки в магазины и на экспорт.',
    950,
    'KGS',
    'food',
    'issyk_kul',
    JSON.stringify(['/src/assets/images/hero_kyrgyzstan_mountains_1796377807967.jpg']),
    '+996772345600',
    '996772345600',
    '',
    '',
    future30,
    0,
    null,
    0,
    null,
    0,
    null,
    0,
    null,
    119,
    14
  );

  await db
    .prepare(
      `INSERT INTO ad_banners (user_id, company_name, title, subtitle, image_url, target_url, placement, region, is_active, status, duration_days, paid_until)
       VALUES (?, ?, ?, ?, ?, ?, 'hero_partner', 'all', 1, 'active', 30, ?)`
    )
    .run(
      u2,
      'Al-Farabi Business Plaza',
      'Флагманские офисы и коммерческие пространства класса A в центре Бишкека',
      'Прямая аренда и продажа от застройщика. Рассрочка 0% и подземный паркинг.',
      '/src/assets/images/promo_banner_business_1796377808018.jpg',
      '#shops',
      future30
    );
}
