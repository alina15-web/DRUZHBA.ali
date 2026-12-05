import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { CATEGORIES, TARIFFS } from '../src/shared/constants.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'druzhba.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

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

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      avatar_url TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT 'bishkek',
      is_banned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      ru TEXT NOT NULL,
      ky TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'Tag',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS tariffs (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL,
      days INTEGER NOT NULL DEFAULT 7,
      price_kgs INTEGER NOT NULL DEFAULT 0,
      ru_title TEXT NOT NULL,
      ky_title TEXT NOT NULL,
      ru_desc TEXT NOT NULL DEFAULT '',
      ky_desc TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS shops (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'services',
      region TEXT NOT NULL DEFAULT 'bishkek',
      phone TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      logo_url TEXT NOT NULL DEFAULT '',
      banner_url TEXT NOT NULL DEFAULT '',
      is_verified INTEGER NOT NULL DEFAULT 0,
      pro_until TEXT,
      views INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      price REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'KGS',
      category TEXT NOT NULL,
      region TEXT NOT NULL,
      images_json TEXT NOT NULL DEFAULT '[]',
      video_url TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      instagram_url TEXT NOT NULL DEFAULT '',
      website_url TEXT NOT NULL DEFAULT '',
      duration_days INTEGER NOT NULL DEFAULT 30,
      expires_at TEXT,
      moderation_note TEXT NOT NULL DEFAULT '',
      is_vip INTEGER NOT NULL DEFAULT 0,
      vip_until TEXT,
      is_promoted INTEGER NOT NULL DEFAULT 0,
      promoted_until TEXT,
      is_highlighted INTEGER NOT NULL DEFAULT 0,
      highlighted_until TEXT,
      is_home_featured INTEGER NOT NULL DEFAULT 0,
      home_featured_until TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      views INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS favorites (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, listing_id)
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (listing_id, buyer_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ad_banners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      company_name TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      target_url TEXT NOT NULL DEFAULT '',
      placement TEXT NOT NULL DEFAULT 'catalog_ribbon',
      region TEXT NOT NULL DEFAULT 'all',
      is_active INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      duration_days INTEGER NOT NULL DEFAULT 30,
      moderation_note TEXT NOT NULL DEFAULT '',
      paid_until TEXT,
      clicks INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL,
      target_id INTEGER NOT NULL,
      plan_id TEXT NOT NULL,
      tariff_title TEXT NOT NULL DEFAULT '',
      target_title TEXT NOT NULL DEFAULT '',
      amount_kgs INTEGER NOT NULL,
      duration_days INTEGER NOT NULL DEFAULT 7,
      payment_method TEXT NOT NULL,
      provider_session_id TEXT NOT NULL DEFAULT '',
      provider_tx_id TEXT NOT NULL DEFAULT '',
      receipt_number TEXT NOT NULL DEFAULT '',
      verification_source TEXT NOT NULL DEFAULT '',
      qr_payload TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      paid_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_type TEXT NOT NULL DEFAULT 'home',
      link_id INTEGER,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_listings_category ON listings(category);
    CREATE INDEX IF NOT EXISTS idx_listings_region ON listings(region);
    CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status);
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
  `);

  // Idempotent upgrades for pre-existing database files
  ensureColumn('listings', 'video_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('listings', 'instagram_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('listings', 'website_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('listings', 'duration_days', 'INTEGER NOT NULL DEFAULT 30');
  ensureColumn('listings', 'expires_at', 'TEXT');
  ensureColumn('listings', 'moderation_note', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('listings', 'is_highlighted', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('listings', 'highlighted_until', 'TEXT');
  ensureColumn('listings', 'is_home_featured', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('listings', 'home_featured_until', 'TEXT');
  ensureColumn('listings', 'clicks', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('shops', 'pro_until', 'TEXT');
  ensureColumn('shops', 'views', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('ad_banners', 'status', "TEXT NOT NULL DEFAULT 'active'");
  ensureColumn('ad_banners', 'duration_days', 'INTEGER NOT NULL DEFAULT 30');
  ensureColumn('ad_banners', 'moderation_note', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('payments', 'tariff_title', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('payments', 'target_title', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('payments', 'duration_days', 'INTEGER NOT NULL DEFAULT 7');
  ensureColumn('payments', 'provider_tx_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('payments', 'receipt_number', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('payments', 'verification_source', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('payments', 'qr_payload', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('payments', 'paid_at', 'TEXT');

  // Seed categories if empty
  const catCount = db.prepare('SELECT COUNT(*) as cnt FROM categories').get() as { cnt: number };
  if (catCount.cnt === 0) {
    const insCat = db.prepare(
      'INSERT INTO categories (id, ru, ky, icon, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)'
    );
    CATEGORIES.forEach((c, idx) => insCat.run(c.id, c.ru, c.ky, c.icon, idx + 1));
  }

  // Seed / sync default tariffs idempotently
  const insTariff = db.prepare(`
    INSERT OR IGNORE INTO tariffs
      (id, target_type, days, price_kgs, ru_title, ky_title, ru_desc, ky_desc, is_active, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  TARIFFS.forEach((tf, idx) => {
    insTariff.run(
      tf.id,
      tf.targetType,
      tf.days,
      tf.priceKgs,
      tf.ruTitle,
      tf.kyTitle,
      tf.ruDesc,
      tf.kyDesc,
      tf.sortOrder ?? idx + 1
    );
  });

  const userCountRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (userCountRow.cnt === 0) {
    seedInitialMarketplace();
  } else {
    db.prepare(
      'UPDATE listings SET is_home_featured = 1, is_highlighted = 1 WHERE id IN (1, 2) AND is_home_featured = 0'
    ).run();
  }
}

export function createNotification(
  userId: number,
  title: string,
  body: string,
  linkType = 'home',
  linkId: number | null = null
): void {
  try {
    db.prepare(
      'INSERT INTO notifications (user_id, title, body, link_type, link_id) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, title, body, linkType, linkId);
  } catch {
    // Non-fatal notification insert
  }
}

function seedInitialMarketplace(): void {
  const demoPass = hashPassword(crypto.randomBytes(24).toString('hex'));

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, phone, whatsapp, password_hash, role, region)
    VALUES (?, ?, ?, ?, ?, 'user', ?)
  `);

  const u1 = insertUser.run('Азамат Токтогулов', 'azamat@druzhba.kg', '+996555120400', '996555120400', demoPass, 'bishkek').lastInsertRowid as number;
  const u2 = insertUser.run('Элитный Дом Бишкек', 'elitdom@druzhba.kg', '+996700880900', '996700880900', demoPass, 'bishkek').lastInsertRowid as number;
  const u3 = insertUser.run('Бекболот Кочкорбаев', 'bekbolot@druzhba.kg', '+996772345600', '996772345600', demoPass, 'naryn').lastInsertRowid as number;
  const u4 = insertUser.run('Tumar Digital Group', 'tumar@druzhba.kg', '+996500450111', '996500450111', demoPass, 'osh_city').lastInsertRowid as number;

  const future30 = new Date(Date.now() + 30 * 86400_000).toISOString();
  const future14 = new Date(Date.now() + 14 * 86400_000).toISOString();
  const future7 = new Date(Date.now() + 7 * 86400_000).toISOString();

  const insertShop = db.prepare(`
    INSERT INTO shops (owner_id, slug, name, description, category, region, phone, whatsapp, banner_url, is_verified, pro_until, views)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);

  const s1 = insertShop.run(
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
  ).lastInsertRowid as number;

  const s2 = insertShop.run(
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
  ).lastInsertRowid as number;

  const s3 = insertShop.run(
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
  ).lastInsertRowid as number;

  const insertListing = db.prepare(`
    INSERT INTO listings (
      user_id, shop_id, title, description, price, currency, category, region,
      images_json, phone, whatsapp, instagram_url, website_url, duration_days, expires_at,
      is_vip, vip_until, is_promoted, promoted_until,
      is_highlighted, highlighted_until, is_home_featured, home_featured_until, status, views, clicks
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 30, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `);

  insertListing.run(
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

  insertListing.run(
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

  insertListing.run(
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

  insertListing.run(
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

  insertListing.run(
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

  insertListing.run(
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

  db.prepare(`
    INSERT INTO ad_banners (user_id, company_name, title, subtitle, image_url, target_url, placement, region, is_active, status, duration_days, paid_until)
    VALUES (?, ?, ?, ?, ?, ?, 'hero_partner', 'all', 1, 'active', 30, ?)
  `).run(
    u2,
    'Al-Farabi Business Plaza',
    'Флагманские офисы и коммерческие пространства класса A в центре Бишкека',
    'Прямая аренда и продажа от застройщика. Рассрочка 0% и подземный паркинг.',
    '/src/assets/images/promo_banner_business_1796377808018.jpg',
    '#shops',
    future30
  );
}
