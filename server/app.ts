import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import path from 'path';
import multer from 'multer';
import Stripe from 'stripe';
import QRCode from 'qrcode';
import { getStore } from '@netlify/blobs';
import { db, initDatabase, hashPassword, verifyPassword, createNotification } from './db.ts';
import { REGIONS, type TariffDef } from '../src/shared/constants.ts';

// Signing secret for session tokens. Every serverless instance must share it, so it
// comes from SESSION_SECRET or, failing that, is generated once and kept in the database.
let SESSION_SECRET = process.env.SESSION_SECRET?.trim() || '';

async function ensureSessionSecret(): Promise<void> {
  if (SESSION_SECRET) return;
  const candidate = crypto.randomBytes(32).toString('hex');
  await db
    .prepare("INSERT INTO app_settings (key, value) VALUES ('session_secret', ?) ON CONFLICT (key) DO NOTHING")
    .run(candidate);
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'session_secret'").get<{ value: string }>();
  SESSION_SECRET = row?.value || candidate;
}

// Uploaded images and videos live in Netlify Blobs and are served back from /uploads/<key>
function uploadsStore() {
  return getStore({ name: 'uploads', consistency: 'strong' });
}

// Chats and payment confirmations are delivered by client polling on Netlify
// (no long-lived WebSocket connections), so pushes are a no-op.
function broadcastToUser(_userId: number, _payload: unknown): void {}

const VALID_REGION_IDS = new Set(REGIONS.map((r) => r.id));

async function isValidCategory(catId: string): Promise<boolean> {
  if (!catId) return false;
  const row = await db.prepare('SELECT id FROM categories WHERE id = ? AND is_active = 1').get(catId);
  return Boolean(row);
}

function getStripeClient(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return null;
  return new Stripe(key);
}

async function getSetting(key: string): Promise<string> {
  const row = await db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value?.trim() || '';
}

async function setSetting(key: string, value: string): Promise<void> {
  await db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(key, value);
}

async function getPaymentGatewayConfig() {
  const stripeEnabled = Boolean(getStripeClient());
  const stripeWebhookConfigured = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
  const qrProviderName = process.env.QR_PROVIDER_NAME?.trim() || await getSetting('qr_provider_name') || 'ELQR / Банки Кыргызстана';
  const qrMerchantId = process.env.QR_MERCHANT_ID?.trim() || await getSetting('qr_merchant_id') || '';
  const qrPayloadTemplate =
    process.env.QR_MERCHANT_PAYLOAD_TEMPLATE?.trim() ||
    await getSetting('qr_payload_template') ||
    'ELQR://pay?merchant={merchantId}&amount={amount}&order={reference}';
  const qrWebhookSecretConfigured = Boolean(process.env.QR_PROVIDER_WEBHOOK_SECRET?.trim());
  const qrGatewayConfigured = Boolean(qrWebhookSecretConfigured && qrMerchantId);

  return {
    stripeEnabled,
    stripeWebhookConfigured,
    qrGatewayConfigured,
    qrProviderName,
    qrMerchantId,
    qrPayloadTemplate,
    qrWebhookEndpoint: '/api/v1/payments/webhook/qr',
    methods: ['qr', 'stripe'],
  };
}

async function getTariffsFromDb(onlyActive = true): Promise<TariffDef[]> {
  const sql = onlyActive
    ? 'SELECT * FROM tariffs WHERE is_active = 1 ORDER BY sort_order ASC'
    : 'SELECT * FROM tariffs ORDER BY sort_order ASC';
  const rows = await db.prepare(sql).all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    targetType: String(r.target_type) as TariffDef['targetType'],
    days: Number(r.days),
    priceKgs: Number(r.price_kgs),
    ruTitle: String(r.ru_title),
    kyTitle: String(r.ky_title),
    ruDesc: String(r.ru_desc || ''),
    kyDesc: String(r.ky_desc || ''),
    isActive: Number(r.is_active),
    sortOrder: Number(r.sort_order),
  }));
}

interface TokenPayload {
  uid: number;
  role: 'user' | 'admin';
  isAdminSession?: boolean;
  exp: number;
}

function signToken(payload: Omit<TokenPayload, 'exp'>, ttlSeconds = 60 * 60 * 24 * 7): string {
  const fullPayload: TokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string | undefined): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const k = part.slice(0, eqIdx).trim();
    const v = decodeURIComponent(part.slice(eqIdx + 1).trim());
    out[k] = v;
  }
  return out;
}

function setSessionCookie(res: Response, name: string, value: string, maxAgeSeconds: number): void {
  res.append(
    'Set-Cookie',
    `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearSessionCookie(res: Response, name: string): void {
  res.append(
    'Set-Cookie',
    `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function isSafeMediaUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/uploads/') || url.startsWith('/src/assets/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeExternalUrl(raw: unknown, mode: 'instagram' | 'website'): { ok: boolean; value: string } {
  if (typeof raw !== 'string') return { ok: true, value: '' };
  const trimmed = raw.trim().slice(0, 300);
  if (!trimmed) return { ok: true, value: '' };

  if (mode === 'instagram') {
    const handleMatch = trimmed.replace(/^@/, '');
    if (/^[a-zA-Z0-9._]{1,60}$/.test(handleMatch) && !trimmed.includes('://')) {
      return { ok: true, value: `https://instagram.com/${handleMatch}` };
    }
  }

  const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, value: '' };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, value: '' };
  }
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

interface AuthedUser {
  id: number;
  name: string;
  email: string;
  phone: string;
  whatsapp: string;
  role: 'user' | 'admin';
  avatar_url: string;
  region: string;
  is_banned: number;
  is_guest: number;
}

// --- Guest posting limits (anti-spam) ---
const GUEST_PROFILES_PER_IP_PER_HOUR = 5;
const GUEST_LISTINGS_PER_DAY = 5;
const GUEST_SESSION_TTL_SECONDS = 60 * 60 * 24 * 365;

function hashIp(ip: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`ip:${ip}`).digest('hex').slice(0, 32);
}

function isoHoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

interface AuthedRequest extends Request {
  user?: AuthedUser;
  isAdminSession?: boolean;
  authViaCookie?: boolean;
}

async function resolveAuth(req: AuthedRequest, _res: Response, next: NextFunction): Promise<void> {
  const cookies = parseCookies(req.headers.cookie);
  const authHeader = req.headers.authorization;
  let bearerToken = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    bearerToken = authHeader.slice(7).trim();
  }

  const userToken = bearerToken || cookies.druzhba_session;
  const adminToken = req.headers['x-admin-token']
    ? String(req.headers['x-admin-token'])
    : cookies.druzhba_admin;

  req.authViaCookie = !bearerToken && Boolean(cookies.druzhba_session);

  const payload = verifyToken(userToken);
  if (payload && payload.uid > 0) {
    const row = await db
      .prepare('SELECT id, name, email, phone, whatsapp, role, avatar_url, region, is_banned, is_guest FROM users WHERE id = ?')
      .get(payload.uid) as AuthedUser | undefined;
    if (row && !row.is_banned) {
      req.user = row;
    }
  }

  const adminPayload = verifyToken(adminToken);
  if (adminPayload?.isAdminSession) {
    req.isAdminSession = true;
  } else if (req.user?.role === 'admin') {
    req.isAdminSession = true;
  }

  next();
}

function checkCsrfIfCookie(req: AuthedRequest, res: Response): boolean {
  if (req.authViaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const xrw = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    let originHostMatches = false;
    if (origin && host) {
      try {
        originHostMatches = new URL(origin).host === String(host);
      } catch {
        originHostMatches = false;
      }
    }
    if (xrw !== 'XMLHttpRequest' && !originHostMatches) {
      res.status(403).json({ error: 'CSRF validation failed' });
      return false;
    }
  }
  return true;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!checkCsrfIfCookie(req, res)) return;
  if (!req.user) {
    res.status(401).json({ error: 'Необходима авторизация' });
    return;
  }
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.isAdminSession) {
    res.status(403).json({ error: 'Требуется доступ администратора' });
    return;
  }
  next();
}

// Netlify Functions accept request bodies up to ~6 MB, so each file is capped at 4 MB
// and the client uploads images one per request.
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const storage = multer.memoryStorage();

function uploadKeyFor(file: Express.Multer.File): string {
  const ext = path.extname(file.originalname).toLowerCase();
  const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.mp4', '.webm'].includes(ext) ? ext : '.jpg';
  return `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`;
}

async function saveUpload(file: Express.Multer.File): Promise<string> {
  const key = uploadKeyFor(file);
  const bytes = file.buffer.buffer.slice(file.buffer.byteOffset, file.buffer.byteOffset + file.buffer.byteLength) as ArrayBuffer;
  await uploadsStore().set(key, bytes, { metadata: { contentType: file.mimetype } });
  return `/uploads/${key}`;
}

const uploadImagesMulter = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 6 },
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Допустимы только изображения JPG, PNG или WEBP'));
    }
  },
});

const uploadVideoMulter = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (['video/mp4', 'video/webm'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Допустимы только видео MP4 или WEBM (до 4 МБ)'));
    }
  },
});

function formatListingRow(row: Record<string, unknown>) {
  const nowIso = new Date().toISOString();
  const isVipActive = Boolean(row.is_vip) && (!row.vip_until || String(row.vip_until) > nowIso);
  const isPromotedActive = Boolean(row.is_promoted) && (!row.promoted_until || String(row.promoted_until) > nowIso);
  const isHighlightedActive =
    Boolean(row.is_highlighted) && (!row.highlighted_until || String(row.highlighted_until) > nowIso);
  const isHomeFeaturedActive =
    Boolean(row.is_home_featured) && (!row.home_featured_until || String(row.home_featured_until) > nowIso);

  let images: string[] = [];
  try {
    const parsed = JSON.parse(String(row.images_json || '[]'));
    if (Array.isArray(parsed)) images = parsed.filter((x) => typeof x === 'string' && isSafeMediaUrl(x));
  } catch {
    images = [];
  }

  return {
    ...row,
    images,
    video_url: typeof row.video_url === 'string' && isSafeMediaUrl(row.video_url) ? row.video_url : '',
    is_vip: isVipActive ? 1 : 0,
    is_promoted: isPromotedActive ? 1 : 0,
    is_highlighted: isHighlightedActive ? 1 : 0,
    is_home_featured: isHomeFeaturedActive ? 1 : 0,
  };
}

type AnyHandler = (req: Request, res: Response, next: NextFunction) => unknown;

/** Express 4 ignores rejected promises; route them to the error handler instead. */
function catchAsync(fn: unknown): unknown {
  if (typeof fn !== 'function') return fn;
  const handler = fn as AnyHandler;
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = handler(req, res, next);
      if (out && typeof (out as Promise<unknown>).catch === 'function') (out as Promise<unknown>).catch(next);
    } catch (err) {
      next(err);
    }
  };
}

export function createApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  for (const method of ['get', 'post', 'put', 'patch', 'delete', 'use'] as const) {
    const original = (app[method] as (...args: unknown[]) => unknown).bind(app);
    (app as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      if (method === 'get' && args.length === 1) return original(...args); // app.get('setting')
      return original(...args.map(catchAsync));
    };
  }

  // Seed data and the shared session secret are ready before any request is handled
  app.use(async (_req, _res, next) => {
    await initDatabase();
    await ensureSessionSecret();
    next();
  });

  const ALLOWED_MOBILE_ORIGINS = new Set([
    'capacitor://localhost',
    'http://localhost',
    'https://localhost',
  ]);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_MOBILE_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Admin-Token,X-Requested-With');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use((req, _res, next) => {
    if (req.url.startsWith('/api/v1/')) {
      req.url = '/api/' + req.url.slice('/api/v1/'.length);
    }
    next();
  });

  async function activatePaymentBenefit(
    paymentId: number,
    verificationSource: 'free' | 'stripe' | 'qr_webhook' | 'admin_verified',
    providerTxId = ''
  ): Promise<void> {
    const payment = await db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as
      | {
          id: number;
          user_id: number;
          target_type: string;
          target_id: number;
          plan_id: string;
          tariff_title: string;
          amount_kgs: number;
          duration_days: number;
          status: string;
        }
      | undefined;
    if (!payment || payment.status === 'paid') return;

    const tariff = (await getTariffsFromDb(false)).find((t) => t.id === payment.plan_id);
    const days = Number(payment.duration_days || tariff?.days || 7);
    const untilIso = new Date(Date.now() + days * 86400_000).toISOString();
    const paidAtIso = new Date().toISOString();
    const dateStamp = paidAtIso.slice(0, 10).replace(/-/g, '');
    const receiptNumber = `DRZ-CHK-${dateStamp}-${payment.id}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const statements: Array<[string, unknown[]]> = [];
    {
      statements.push([
        `UPDATE payments
         SET status = 'paid', verification_source = ?, provider_tx_id = COALESCE(NULLIF(?, ''), provider_tx_id),
             receipt_number = ?, paid_at = ?
         WHERE id = ?`
      , [verificationSource, providerTxId, receiptNumber, paidAtIso, payment.id]]);

      if (payment.target_type === 'listing_free' || payment.target_type === 'listing_publish') {
        statements.push([
          `UPDATE listings
           SET status = 'active', duration_days = ?, expires_at = ?, updated_at = datetime('now')
           WHERE id = ? AND status != 'disabled'`
        , [days, untilIso, payment.target_id]]);
      } else if (payment.target_type === 'listing_vip') {
        statements.push([
          `UPDATE listings
           SET status = 'active', is_vip = 1, vip_until = ?,
               expires_at = CASE WHEN expires_at IS NULL OR expires_at < ? THEN ? ELSE expires_at END,
               updated_at = datetime('now')
           WHERE id = ? AND status != 'disabled'`
        , [untilIso, untilIso, untilIso, payment.target_id]]);
      } else if (payment.target_type === 'listing_top') {
        statements.push([
          `UPDATE listings
           SET status = 'active', is_promoted = 1, promoted_until = ?, created_at = datetime('now'),
               expires_at = CASE WHEN expires_at IS NULL OR expires_at < ? THEN ? ELSE expires_at END,
               updated_at = datetime('now')
           WHERE id = ? AND status != 'disabled'`
        , [untilIso, untilIso, untilIso, payment.target_id]]);
      } else if (payment.target_type === 'listing_highlight') {
        statements.push([
          `UPDATE listings
           SET status = 'active', is_highlighted = 1, highlighted_until = ?,
               expires_at = CASE WHEN expires_at IS NULL OR expires_at < ? THEN ? ELSE expires_at END,
               updated_at = datetime('now')
           WHERE id = ? AND status != 'disabled'`
        , [untilIso, untilIso, untilIso, payment.target_id]]);
      } else if (payment.target_type === 'listing_home_slot') {
        statements.push([
          `UPDATE listings
           SET status = 'active', is_home_featured = 1, home_featured_until = ?,
               expires_at = CASE WHEN expires_at IS NULL OR expires_at < ? THEN ? ELSE expires_at END,
               updated_at = datetime('now')
           WHERE id = ? AND status != 'disabled'`
        , [untilIso, untilIso, untilIso, payment.target_id]]);
      } else if (payment.target_type === 'ad_banner') {
        statements.push([
          `UPDATE ad_banners
           SET is_active = 1, status = 'active', duration_days = ?, paid_until = ?
           WHERE id = ? AND status != 'disabled'`
        , [days, untilIso, payment.target_id]]);
      } else if (payment.target_type === 'shop_pro') {
        statements.push(['UPDATE shops SET is_verified = 1, pro_until = ? WHERE id = ?', [untilIso, payment.target_id]]);
      }
    }
    await db.transaction(statements);

    const serviceName = payment.tariff_title || tariff?.ruTitle || payment.plan_id;
    await createNotification(
      payment.user_id,
      'Оплата подтверждена · Услуга запущена',
      `Платёж на ${payment.amount_kgs} сом (чек ${receiptNumber}) подтверждён. «${serviceName}» автоматически активирована.`,
      'account',
      payment.id
    );
    broadcastToUser(payment.user_id, { type: 'notification' });
    broadcastToUser(payment.user_id, { type: 'payment:confirmed', paymentId: payment.id, receiptNumber });
  }

  // Raw-body signed webhooks BEFORE express.json()
  app.post('/api/payments/webhook/stripe', express.raw({ type: 'application/json' }), async (req: Request, res: Response) => {
    const stripe = getStripeClient();
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    const sig = req.headers['stripe-signature'];
    if (!stripe || !webhookSecret || typeof sig !== 'string') {
      res.status(400).json({ error: 'Stripe webhook не настроен' });
      return;
    }
    try {
      const event = stripe.webhooks.constructEvent(req.body as Buffer, sig, webhookSecret);
      if (event.type === 'checkout.session.completed') {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.payment_status === 'paid') {
          const paymentRow = await db
            .prepare('SELECT id, amount_kgs FROM payments WHERE provider_session_id = ?')
            .get(session.id) as { id: number; amount_kgs: number } | undefined;
          if (paymentRow && session.amount_total === paymentRow.amount_kgs * 100) {
            await activatePaymentBenefit(
              paymentRow.id,
              'stripe',
              typeof session.payment_intent === 'string' ? session.payment_intent : session.id
            );
          }
        }
      }
      res.json({ received: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid Stripe signature' });
    }
  });

  app.post('/api/payments/webhook/qr', express.raw({ type: 'application/json' }), async (req: Request, res: Response) => {
    const secret = process.env.QR_PROVIDER_WEBHOOK_SECRET?.trim();
    if (!secret) {
      res.status(503).json({ error: 'QR webhook secret is not configured' });
      return;
    }
    const rawBuf = req.body as Buffer;
    const sigHeader = typeof req.headers['x-qr-signature'] === 'string' ? req.headers['x-qr-signature'].trim() : '';
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';

    let verified = false;
    if (sigHeader) {
      const expectedHex = crypto.createHmac('sha256', secret).update(rawBuf).digest('hex');
      const a = Buffer.from(sigHeader);
      const b = Buffer.from(expectedHex);
      verified = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const a = Buffer.from(token);
      const b = Buffer.from(secret);
      verified = a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    if (!verified) {
      res.status(401).json({ error: 'Invalid QR webhook signature' });
      return;
    }

    try {
      const payload = JSON.parse(rawBuf.toString('utf8')) as {
        paymentId?: number;
        referenceCode?: string;
        amountKgs?: number;
        status?: string;
        transactionId?: string;
      };
      if (payload.status !== 'paid' && payload.status !== 'success') {
        res.json({ received: true, activated: false });
        return;
      }

      const paymentRow = payload.paymentId
        ? (await db.prepare('SELECT id, amount_kgs FROM payments WHERE id = ?').get(Number(payload.paymentId)) as
            | { id: number; amount_kgs: number }
            | undefined)
        : (await db.prepare('SELECT id, amount_kgs FROM payments WHERE provider_session_id = ?').get(String(payload.referenceCode || '')) as
            | { id: number; amount_kgs: number }
            | undefined);

      if (!paymentRow) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }
      if (Number(payload.amountKgs) !== paymentRow.amount_kgs) {
        res.status(400).json({ error: 'Payment amount mismatch' });
        return;
      }

      await activatePaymentBenefit(paymentRow.id, 'qr_webhook', cleanText(payload.transactionId, 100));
      res.json({ received: true, activated: true });
    } catch {
      res.status(400).json({ error: 'Malformed QR webhook JSON' });
    }
  });

  app.use(express.json({ limit: '2mb' }));
  // Uploaded media, stored in Netlify Blobs
  app.get('/uploads/:key', async (req: Request, res: Response) => {
    const key = String(req.params.key || '');
    if (!/^[\w-]+\.(jpg|jpeg|png|webp|mp4|webm)$/i.test(key)) {
      res.status(404).end();
      return;
    }
    const entry = await uploadsStore().getWithMetadata(key, { type: 'arrayBuffer' });
    if (!entry) {
      res.status(404).end();
      return;
    }
    const contentType = typeof entry.metadata?.contentType === 'string' ? entry.metadata.contentType : 'application/octet-stream';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(Buffer.from(entry.data));
  });

  app.use(resolveAuth);

  // --- Health & Mobile Discovery ---
  app.get('/api/health', async (_req, res) => {
    res.json({ ok: true, service: 'DRUZHBA', apiVersion: 'v1' });
  });

  app.get('/api/meta', async (_req, res) => {
    res.json({
      brand: 'DRUZHBA',
      apiVersion: 'v1',
      androidPackage: 'kg.druzhba.app',
      authScheme: 'Bearer',
      websocketPath: '/ws',
      features: ['ads', 'my_ads', 'video_upload', 'shops', 'vip', 'home_slots', 'banners', 'chat', 'notifications', 'payments', 'qr_payments'],
    });
  });

  app.get('/api/categories', async (_req, res) => {
    const rows = await db.prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC').all();
    res.json({ categories: rows });
  });

  app.get('/api/tariffs', async (_req, res) => {
    res.json({ tariffs: (await getTariffsFromDb(true)) });
  });

  app.get('/api/advertisers', async (_req, res) => {
    const rows = await db
      .prepare(
        `SELECT u.id, u.name, u.region, u.avatar_url,
                COUNT(l.id) as ads_count,
                COALESCE(SUM(l.views), 0) as total_views,
                MAX(l.is_vip) as has_vip
         FROM users u
         JOIN listings l ON l.user_id = u.id AND l.status = 'active'
         WHERE u.is_banned = 0
         GROUP BY u.id
         ORDER BY total_views DESC, ads_count DESC
         LIMIT 8`
      )
      .all();
    res.json({ advertisers: rows });
  });

  // --- Auth ---
  app.post('/api/auth/register', async (req: AuthedRequest, res: Response) => {
    const name = cleanText(req.body?.name, 80);
    const email = cleanText(req.body?.email, 120).toLowerCase();
    const phone = cleanText(req.body?.phone, 32);
    const whatsapp = cleanText(req.body?.whatsapp, 32) || phone.replace(/\D/g, '');
    const region = VALID_REGION_IDS.has(req.body?.region) ? String(req.body.region) : 'bishkek';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2 || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Укажите корректное имя, email и пароль (минимум 6 символов)' });
      return;
    }

    const existing = await db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'Пользователь с таким email уже зарегистрирован' });
      return;
    }

    const passwordHash = hashPassword(password);
    const info = await db
      .prepare(
        `INSERT INTO users (name, email, phone, whatsapp, password_hash, role, region)
         VALUES (?, ?, ?, ?, ?, 'user', ?)`
      )
      .run(name, email, phone, whatsapp, passwordHash, region);

    const user = await db
      .prepare('SELECT id, name, email, phone, whatsapp, role, avatar_url, region, is_banned, is_guest FROM users WHERE id = ?')
      .get(info.lastInsertRowid) as AuthedUser;

    await createNotification(
      user.id,
      'Добро пожаловать в DRUZHBA!',
      'Создайте свою рекламу в разделе «Моя реклама» и запустите продвижение онлайн.',
      'my_ads',
      null
    );

    const token = signToken({ uid: user.id, role: user.role });
    setSessionCookie(res, 'druzhba_session', token, 60 * 60 * 24 * 7);
    res.status(201).json({ user, token });
  });

  app.post('/api/auth/login', async (req: AuthedRequest, res: Response) => {
    const email = cleanText(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    const row = await db
      .prepare('SELECT id, name, email, phone, whatsapp, password_hash, role, avatar_url, region, is_banned, is_guest FROM users WHERE email = ?')
      .get(email) as (AuthedUser & { password_hash: string }) | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Неверный email или пароль' });
      return;
    }
    if (row.is_banned) {
      res.status(403).json({ error: 'Аккаунт заблокирован администрацией' });
      return;
    }

    const { password_hash: _ph, ...user } = row;
    const token = signToken({ uid: user.id, role: user.role });
    setSessionCookie(res, 'druzhba_session', token, 60 * 60 * 24 * 7);
    res.json({ user, token });
  });

  // Guest profile: lets a visitor post ads with only a name and phone number.
  // The profile lives in a long-lived session cookie in their browser, so they can
  // later edit or delete their own ads. No email or password is involved.
  app.post('/api/auth/guest', async (req: AuthedRequest, res: Response) => {
    // Only the site's own scripts can send this header (blocks cross-site form posts)
    if (req.headers['x-requested-with'] !== 'XMLHttpRequest') {
      res.status(403).json({ error: 'Запрос отклонён' });
      return;
    }
    if (req.user) {
      res.json({ user: req.user });
      return;
    }

    const name = cleanText(req.body?.name, 80) || 'Гость';
    const phone = cleanText(req.body?.phone, 32);
    const whatsapp = cleanText(req.body?.whatsapp, 32) || phone.replace(/\D/g, '');
    const region = VALID_REGION_IDS.has(req.body?.region) ? String(req.body.region) : 'bishkek';

    const ipHash = hashIp(req.ip || 'unknown');
    const recent = await db
      .prepare('SELECT COUNT(*) as cnt FROM users WHERE signup_ip_hash = ? AND created_at > ?')
      .get<{ cnt: number }>(ipHash, isoHoursAgo(1));
    if ((recent?.cnt || 0) >= GUEST_PROFILES_PER_IP_PER_HOUR) {
      res.status(429).json({ error: 'Слишком много новых объявлений с этого устройства. Попробуйте через час.' });
      return;
    }

    const guestEmail = `guest-${crypto.randomBytes(9).toString('hex')}@guest.druzhba`;
    const info = await db
      .prepare(
        `INSERT INTO users (name, email, phone, whatsapp, password_hash, role, region, is_guest, signup_ip_hash)
         VALUES (?, ?, ?, ?, '!guest', 'user', ?, 1, ?)`
      )
      .run(name, guestEmail, phone, whatsapp, region, ipHash);

    const user = await db
      .prepare('SELECT id, name, email, phone, whatsapp, role, avatar_url, region, is_banned, is_guest FROM users WHERE id = ?')
      .get(info.lastInsertRowid) as AuthedUser;

    const token = signToken({ uid: user.id, role: 'user' }, GUEST_SESSION_TTL_SECONDS);
    setSessionCookie(res, 'druzhba_session', token, GUEST_SESSION_TTL_SECONDS);
    res.status(201).json({ user, token });
  });

  app.post('/api/auth/logout', async (_req, res) => {
    clearSessionCookie(res, 'druzhba_session');
    res.json({ ok: true });
  });

  app.get('/api/auth/me', async (req: AuthedRequest, res: Response) => {
    if (!req.user) {
      res.json({ user: null });
      return;
    }
    res.json({ user: req.user });
  });

  app.patch('/api/auth/profile', requireAuth, async (req: AuthedRequest, res: Response) => {
    const name = cleanText(req.body?.name, 80);
    const phone = cleanText(req.body?.phone, 32);
    const whatsapp = cleanText(req.body?.whatsapp, 32);
    const region = VALID_REGION_IDS.has(req.body?.region) ? String(req.body.region) : req.user!.region;
    const avatarUrl = cleanText(req.body?.avatar_url, 500);

    if (name.length < 2) {
      res.status(400).json({ error: 'Имя должно содержать не менее 2 символов' });
      return;
    }
    if (avatarUrl && !isSafeMediaUrl(avatarUrl)) {
      res.status(400).json({ error: 'Некорректная ссылка на аватар' });
      return;
    }

    await db.prepare(
      'UPDATE users SET name = ?, phone = ?, whatsapp = ?, region = ?, avatar_url = ? WHERE id = ?'
    ).run(name, phone, whatsapp, region, avatarUrl, req.user!.id);

    const updated = await db
      .prepare('SELECT id, name, email, phone, whatsapp, role, avatar_url, region, is_banned, is_guest FROM users WHERE id = ?')
      .get(req.user!.id) as AuthedUser;
    res.json({ user: updated });
  });

  // --- File Uploads ---
  app.post('/api/upload', requireAuth, async (req: AuthedRequest, res: Response) => {
    uploadImagesMulter.array('images', 6)(req, res, (err) => {
      if (err) {
        const tooLarge = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
        res.status(400).json({
          error: tooLarge ? 'Файл слишком большой (максимум 4 МБ)' : err instanceof Error ? err.message : 'Ошибка загрузки файлов',
        });
        return;
      }
      const files = (req.files as Express.Multer.File[]) || [];
      Promise.all(files.map(saveUpload))
        .then((urls) => res.json({ urls }))
        .catch(() => res.status(500).json({ error: 'Не удалось сохранить файлы' }));
    });
  });

  app.post('/api/upload-video', requireAuth, async (req: AuthedRequest, res: Response) => {
    uploadVideoMulter.single('video')(req, res, (err) => {
      if (err) {
        const tooLarge = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
        res.status(400).json({
          error: tooLarge ? 'Видео слишком большое (максимум 4 МБ)' : err instanceof Error ? err.message : 'Ошибка загрузки видео',
        });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Видеофайл не выбран' });
        return;
      }
      saveUpload(req.file)
        .then((url) => res.json({ url }))
        .catch(() => res.status(500).json({ error: 'Не удалось сохранить видео' }));
    });
  });

  // --- Notifications ---
  app.get('/api/notifications', requireAuth, async (req: AuthedRequest, res: Response) => {
    const rows = await db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30')
      .all(req.user!.id);
    const unreadRow = await db
      .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(req.user!.id) as { cnt: number };
    res.json({ notifications: rows, unreadCount: unreadRow.cnt });
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthedRequest, res: Response) => {
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  // --- Listings / Personal Ads ---
  app.get('/api/listings', async (req: AuthedRequest, res: Response) => {
    const q = cleanText(req.query.q, 120);
    const category = cleanText(req.query.category, 40);
    const region = cleanText(req.query.region, 40);
    const minPrice = Number(req.query.minPrice);
    const maxPrice = Number(req.query.maxPrice);
    const shopId = Number(req.query.shopId);
    const userId = Number(req.query.userId);
    const vipOnly = req.query.vipOnly === '1' || req.query.vipOnly === 'true';
    const homeFeatured = req.query.homeFeatured === '1';
    const sort = cleanText(req.query.sort, 20);
    const includeAllStatuses = req.query.mine === '1' && req.user;

    const nowIso = new Date().toISOString();
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (includeAllStatuses) {
      conditions.push('l.user_id = ?');
      params.push(req.user!.id);
    } else {
      conditions.push("l.status = 'active'");
      conditions.push('(l.expires_at IS NULL OR l.expires_at > ?)');
      params.push(nowIso);
    }

    if (q) {
      conditions.push('(l.title LIKE ? OR l.description LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
    if (category && category !== 'all' && await isValidCategory(category)) {
      conditions.push('l.category = ?');
      params.push(category);
    }
    if (region && region !== 'all' && VALID_REGION_IDS.has(region)) {
      conditions.push('l.region = ?');
      params.push(region);
    }
    if (Number.isFinite(minPrice) && minPrice > 0) {
      conditions.push('l.price >= ?');
      params.push(minPrice);
    }
    if (Number.isFinite(maxPrice) && maxPrice > 0) {
      conditions.push('l.price <= ?');
      params.push(maxPrice);
    }
    if (Number.isInteger(shopId) && shopId > 0) {
      conditions.push('l.shop_id = ?');
      params.push(shopId);
    }
    if (Number.isInteger(userId) && userId > 0) {
      conditions.push('l.user_id = ?');
      params.push(userId);
    }
    if (vipOnly) {
      conditions.push('l.is_vip = 1');
    }
    if (homeFeatured) {
      conditions.push('l.is_home_featured = 1');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    let orderBy = 'ORDER BY l.is_vip DESC, l.is_promoted DESC, l.is_highlighted DESC, l.created_at DESC';
    if (sort === 'price_asc') orderBy = 'ORDER BY l.price ASC, l.created_at DESC';
    else if (sort === 'price_desc') orderBy = 'ORDER BY l.price DESC, l.created_at DESC';
    else if (sort === 'popular') orderBy = 'ORDER BY l.views DESC, l.created_at DESC';
    else if (sort === 'newest') orderBy = 'ORDER BY l.is_vip DESC, l.is_promoted DESC, l.id DESC';

    const rows = await db
      .prepare(
        `SELECT l.*, u.name as seller_name, u.avatar_url as seller_avatar,
                s.name as shop_name, s.is_verified as shop_verified
         FROM listings l
         JOIN users u ON u.id = l.user_id
         LEFT JOIN shops s ON s.id = l.shop_id
         ${whereClause}
         ${orderBy}
         LIMIT 120`
      )
      .all(...params) as Record<string, unknown>[];

    res.json({ listings: rows.map(formatListingRow) });
  });

  app.get('/api/listings/:id', async (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Некорректный ID объявления' });
      return;
    }

    const row = await db
      .prepare(
        `SELECT l.*, u.name as seller_name, u.avatar_url as seller_avatar, u.created_at as seller_since,
                s.name as shop_name, s.slug as shop_slug, s.is_verified as shop_verified
         FROM listings l
         JOIN users u ON u.id = l.user_id
         LEFT JOIN shops s ON s.id = l.shop_id
         WHERE l.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Реклама не найдена' });
      return;
    }

    const isOwnerOrAdmin = Boolean(req.user && req.user.id === Number(row.user_id)) || Boolean(req.isAdminSession);
    if (String(row.status) !== 'active' && !isOwnerOrAdmin) {
      res.status(404).json({ error: 'Реклама временно недоступна' });
      return;
    }

    await db.prepare('UPDATE listings SET views = views + 1 WHERE id = ?').run(id);
    res.json({ listing: formatListingRow({ ...row, views: Number(row.views) + 1 }) });
  });

  app.post('/api/listings/:id/click', async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (Number.isInteger(id) && id > 0) {
      await db.prepare('UPDATE listings SET clicks = clicks + 1 WHERE id = ?').run(id);
    }
    res.json({ ok: true });
  });

  app.post('/api/listings', requireAuth, async (req: AuthedRequest, res: Response) => {
    const title = cleanText(req.body?.title, 140);
    const description = cleanText(req.body?.description, 4000);
    const price = Number(req.body?.price ?? 0);
    const currency = req.body?.currency === 'USD' ? 'USD' : 'KGS';
    const category = String(req.body?.category || '');
    const region = String(req.body?.region || '');
    const phone = cleanText(req.body?.phone, 32) || req.user!.phone;
    const whatsapp = cleanText(req.body?.whatsapp, 32) || req.user!.whatsapp;
    const videoUrl = cleanText(req.body?.video_url, 500);
    const shopIdRaw = req.body?.shop_id ? Number(req.body.shop_id) : null;
    const planId = cleanText(req.body?.plan_id, 40) || 'free';

    const ig = normalizeExternalUrl(req.body?.instagram_url, 'instagram');
    const site = normalizeExternalUrl(req.body?.website_url, 'website');

    if (title.length < 3 || description.length < 10) {
      res.status(400).json({ error: 'Укажите название рекламы (от 3 симв.) и текст (от 10 симв.)' });
      return;
    }
    if (!await isValidCategory(category)) {
      res.status(400).json({ error: 'Выберите корректную категорию' });
      return;
    }
    if (!VALID_REGION_IDS.has(region)) {
      res.status(400).json({ error: 'Выберите корректный регион Кыргызстана' });
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      res.status(400).json({ error: 'Некорректная стоимость' });
      return;
    }
    if (videoUrl && !isSafeMediaUrl(videoUrl)) {
      res.status(400).json({ error: 'Некорректная ссылка на видео' });
      return;
    }
    if (!ig.ok || !site.ok) {
      res.status(400).json({ error: 'Укажите корректную ссылку на Instagram или сайт (https://...)' });
      return;
    }

    // Guests give their contact name with the ad; it becomes their public seller name
    if (req.user!.is_guest) {
      const sellerName = cleanText(req.body?.seller_name, 80);
      if (sellerName.length < 2) {
        res.status(400).json({ error: 'Укажите ваше имя (минимум 2 символа)' });
        return;
      }
      if (phone.replace(/\D/g, '').length < 6) {
        res.status(400).json({ error: 'Укажите номер телефона, чтобы покупатели могли с вами связаться' });
        return;
      }
      const todayCount = await db
        .prepare('SELECT COUNT(*) as cnt FROM listings WHERE user_id = ? AND created_at > ?')
        .get<{ cnt: number }>(req.user!.id, isoHoursAgo(24));
      if ((todayCount?.cnt || 0) >= GUEST_LISTINGS_PER_DAY) {
        res.status(429).json({ error: `Без регистрации можно разместить до ${GUEST_LISTINGS_PER_DAY} объявлений в сутки.` });
        return;
      }
      await db
        .prepare('UPDATE users SET name = ?, phone = ?, whatsapp = ? WHERE id = ?')
        .run(sellerName, phone, whatsapp, req.user!.id);
    }

    const tariff = (await getTariffsFromDb(true)).find((t) => t.id === planId && t.targetType.startsWith('listing_'));
    const requiresPayment = Boolean(tariff && tariff.priceKgs > 0);
    const durationDays = tariff ? tariff.days : 14;
    const initialStatus = requiresPayment ? 'pending_payment' : 'active';
    const expiresAt = requiresPayment ? null : new Date(Date.now() + durationDays * 86400_000).toISOString();

    let validShopId: number | null = null;
    if (shopIdRaw && Number.isInteger(shopIdRaw)) {
      const shop = await db.prepare('SELECT id FROM shops WHERE id = ? AND owner_id = ?').get(shopIdRaw, req.user!.id) as
        | { id: number }
        | undefined;
      if (!shop) {
        res.status(403).json({ error: 'Выбранная бизнес-страница не принадлежит вам' });
        return;
      }
      validShopId = shop.id;
    }

    const rawImages = Array.isArray(req.body?.images) ? req.body.images : [];
    const safeImages = rawImages
      .filter((x: unknown): x is string => typeof x === 'string' && isSafeMediaUrl(x))
      .slice(0, 6);

    const info = await db
      .prepare(
        `INSERT INTO listings (
           user_id, shop_id, title, description, price, currency, category, region,
           images_json, video_url, phone, whatsapp, instagram_url, website_url, duration_days, expires_at, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user!.id,
        validShopId,
        title,
        description,
        price,
        currency,
        category,
        region,
        JSON.stringify(safeImages),
        videoUrl,
        phone,
        whatsapp,
        ig.value,
        site.value,
        durationDays,
        expiresAt,
        initialStatus
      );

    const created = await db.prepare('SELECT * FROM listings WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
    res.status(201).json({
      listing: formatListingRow(created),
      requiresPayment,
      selectedTariff: tariff || null,
    });
  });

  app.put('/api/listings/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Некорректный ID' });
      return;
    }
    const existing = await db.prepare('SELECT * FROM listings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Реклама не найдена' });
      return;
    }
    if (Number(existing.user_id) !== req.user!.id && !req.isAdminSession) {
      res.status(403).json({ error: 'Нет прав на редактирование' });
      return;
    }

    const title = cleanText(req.body?.title, 140) || String(existing.title);
    const description = cleanText(req.body?.description, 4000) || String(existing.description);
    const price = req.body?.price !== undefined ? Number(req.body.price) : Number(existing.price);
    const currency = req.body?.currency === 'USD' ? 'USD' : req.body?.currency === 'KGS' ? 'KGS' : String(existing.currency);
    const category = await isValidCategory(String(req.body?.category || '')) ? String(req.body.category) : String(existing.category);
    const region = VALID_REGION_IDS.has(req.body?.region) ? String(req.body.region) : String(existing.region);
    const phone = req.body?.phone !== undefined ? cleanText(req.body.phone, 32) : String(existing.phone);
    const whatsapp = req.body?.whatsapp !== undefined ? cleanText(req.body.whatsapp, 32) : String(existing.whatsapp);
    const videoUrl =
      req.body?.video_url !== undefined ? cleanText(req.body.video_url, 500) : String(existing.video_url || '');

    const ig =
      req.body?.instagram_url !== undefined
        ? normalizeExternalUrl(req.body.instagram_url, 'instagram')
        : { ok: true, value: String(existing.instagram_url || '') };
    const site =
      req.body?.website_url !== undefined
        ? normalizeExternalUrl(req.body.website_url, 'website')
        : { ok: true, value: String(existing.website_url || '') };

    if (!ig.ok || !site.ok) {
      res.status(400).json({ error: 'Некорректная ссылка на Instagram или сайт' });
      return;
    }
    if (videoUrl && !isSafeMediaUrl(videoUrl)) {
      res.status(400).json({ error: 'Некорректная ссылка на видео' });
      return;
    }

    // Prevent owners from activating disabled or unpaid ads by editing
    const currentStatus = String(existing.status);
    let nextStatus = currentStatus;
    if (req.isAdminSession && ['active', 'moderation', 'disabled', 'archived', 'pending_payment'].includes(req.body?.status)) {
      nextStatus = String(req.body.status);
    } else if (
      ['active', 'archived'].includes(currentStatus) &&
      ['active', 'archived'].includes(req.body?.status)
    ) {
      nextStatus = String(req.body.status);
    }

    let imagesJson = String(existing.images_json);
    if (Array.isArray(req.body?.images)) {
      const safeImages = req.body.images
        .filter((x: unknown): x is string => typeof x === 'string' && isSafeMediaUrl(x))
        .slice(0, 6);
      imagesJson = JSON.stringify(safeImages);
    }

    if (!Number.isFinite(price) || price < 0) {
      res.status(400).json({ error: 'Некорректная стоимость' });
      return;
    }

    await db.prepare(
      `UPDATE listings
       SET title = ?, description = ?, price = ?, currency = ?, category = ?, region = ?,
           images_json = ?, video_url = ?, phone = ?, whatsapp = ?, instagram_url = ?, website_url = ?,
           status = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      title,
      description,
      price,
      currency,
      category,
      region,
      imagesJson,
      videoUrl,
      phone,
      whatsapp,
      ig.value,
      site.value,
      nextStatus,
      id
    );

    const updated = await db.prepare('SELECT * FROM listings WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ listing: formatListingRow(updated) });
  });

  app.delete('/api/listings/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = await db.prepare('SELECT user_id FROM listings WHERE id = ?').get(id) as { user_id: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Реклама не найдена' });
      return;
    }
    if (existing.user_id !== req.user!.id && !req.isAdminSession) {
      res.status(403).json({ error: 'Нет прав на удаление' });
      return;
    }
    await db.prepare('DELETE FROM listings WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- Complaints / Reports ---
  app.post('/api/reports', requireAuth, async (req: AuthedRequest, res: Response) => {
    const listingId = Number(req.body?.listingId);
    const reason = cleanText(req.body?.reason, 120);
    const details = cleanText(req.body?.details, 800);
    if (!Number.isInteger(listingId) || listingId <= 0 || reason.length < 3) {
      res.status(400).json({ error: 'Укажите причину жалобы' });
      return;
    }
    const listing = await db.prepare('SELECT id FROM listings WHERE id = ?').get(listingId);
    if (!listing) {
      res.status(404).json({ error: 'Реклама не найдена' });
      return;
    }
    await db.prepare('INSERT INTO reports (listing_id, reporter_id, reason, details) VALUES (?, ?, ?, ?)').run(
      listingId,
      req.user!.id,
      reason,
      details
    );
    res.status(201).json({ ok: true });
  });

  // --- Favorites ---
  app.get('/api/favorites', requireAuth, async (req: AuthedRequest, res: Response) => {
    const rows = await db
      .prepare(
        `SELECT l.*, u.name as seller_name, s.name as shop_name, s.is_verified as shop_verified
         FROM favorites f
         JOIN listings l ON l.id = f.listing_id
         JOIN users u ON u.id = l.user_id
         LEFT JOIN shops s ON s.id = l.shop_id
         WHERE f.user_id = ?
         ORDER BY f.created_at DESC`
      )
      .all(req.user!.id) as Record<string, unknown>[];
    res.json({ listings: rows.map(formatListingRow), ids: rows.map((r) => Number(r.id)) });
  });

  app.post('/api/favorites/:listingId', requireAuth, async (req: AuthedRequest, res: Response) => {
    const listingId = Number(req.params.listingId);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      res.status(400).json({ error: 'Некорректный ID' });
      return;
    }
    const existsListing = await db.prepare('SELECT id FROM listings WHERE id = ?').get(listingId);
    if (!existsListing) {
      res.status(404).json({ error: 'Реклама не найдена' });
      return;
    }
    const existing = await db
      .prepare('SELECT 1 FROM favorites WHERE user_id = ? AND listing_id = ?')
      .get(req.user!.id, listingId);

    if (existing) {
      await db.prepare('DELETE FROM favorites WHERE user_id = ? AND listing_id = ?').run(req.user!.id, listingId);
      res.json({ favorited: false });
    } else {
      await db.prepare('INSERT INTO favorites (user_id, listing_id) VALUES (?, ?)').run(req.user!.id, listingId);
      res.json({ favorited: true });
    }
  });

  // --- Business Pages / Shops ---
  app.get('/api/shops', async (req: Request, res: Response) => {
    const region = cleanText(req.query.region, 40);
    const category = cleanText(req.query.category, 40);
    const q = cleanText(req.query.q, 80);

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (region && region !== 'all' && VALID_REGION_IDS.has(region)) {
      conditions.push('s.region = ?');
      params.push(region);
    }
    if (category && category !== 'all' && await isValidCategory(category)) {
      conditions.push('s.category = ?');
      params.push(category);
    }
    if (q) {
      conditions.push('(s.name LIKE ? OR s.description LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await db
      .prepare(
        `SELECT s.*, u.name as owner_name,
                (SELECT COUNT(*) FROM listings l WHERE l.shop_id = s.id AND l.status = 'active') as listings_count
         FROM shops s
         JOIN users u ON u.id = s.owner_id
         ${whereClause}
         ORDER BY s.is_verified DESC, s.views DESC, s.created_at DESC`
      )
      .all(...params);
    res.json({ shops: rows });
  });

  app.get('/api/shops/:id', async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const shop = await db
      .prepare(
        `SELECT s.*, u.name as owner_name
         FROM shops s
         JOIN users u ON u.id = s.owner_id
         WHERE s.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Компания не найдена' });
      return;
    }
    await db.prepare('UPDATE shops SET views = views + 1 WHERE id = ?').run(id);
    const listings = await db
      .prepare(
        `SELECT l.*, u.name as seller_name, s.name as shop_name, s.is_verified as shop_verified
         FROM listings l
         JOIN users u ON u.id = l.user_id
         LEFT JOIN shops s ON s.id = l.shop_id
         WHERE l.shop_id = ? AND l.status = 'active'
         ORDER BY l.is_vip DESC, l.created_at DESC`
      )
      .all(id) as Record<string, unknown>[];
    res.json({ shop: { ...shop, views: Number(shop.views || 0) + 1 }, listings: listings.map(formatListingRow) });
  });

  app.post('/api/shops', requireAuth, async (req: AuthedRequest, res: Response) => {
    const name = cleanText(req.body?.name, 80);
    const description = cleanText(req.body?.description, 1000);
    const category = await isValidCategory(String(req.body?.category || '')) ? String(req.body.category) : 'services';
    const region = VALID_REGION_IDS.has(req.body?.region) ? String(req.body.region) : req.user!.region;
    const phone = cleanText(req.body?.phone, 32) || req.user!.phone;
    const whatsapp = cleanText(req.body?.whatsapp, 32) || req.user!.whatsapp;
    const logoUrl = cleanText(req.body?.logo_url, 500);
    const bannerUrl = cleanText(req.body?.banner_url, 500);

    if (name.length < 3) {
      res.status(400).json({ error: 'Название бизнеса должно содержать минимум 3 символа' });
      return;
    }
    if (!isSafeMediaUrl(logoUrl) || !isSafeMediaUrl(bannerUrl)) {
      res.status(400).json({ error: 'Некорректная ссылка на изображение' });
      return;
    }

    const slugBase =
      name
        .toLowerCase()
        .replace(/[^a-zа-яё0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '') || 'business';
    const slug = `${slugBase}-${crypto.randomBytes(3).toString('hex')}`;

    const info = await db
      .prepare(
        `INSERT INTO shops (owner_id, slug, name, description, category, region, phone, whatsapp, logo_url, banner_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, slug, name, description, category, region, phone, whatsapp, logoUrl, bannerUrl);

    const created = await db.prepare('SELECT * FROM shops WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ shop: created });
  });

  app.delete('/api/shops/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const shop = await db.prepare('SELECT owner_id FROM shops WHERE id = ?').get(id) as { owner_id: number } | undefined;
    if (!shop) {
      res.status(404).json({ error: 'Бизнес-страница не найдена' });
      return;
    }
    if (shop.owner_id !== req.user!.id && !req.isAdminSession) {
      res.status(403).json({ error: 'Нет прав' });
      return;
    }
    await db.prepare('DELETE FROM shops WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- Internal Real-Time Chat ---
  app.get('/api/chats', requireAuth, async (req: AuthedRequest, res: Response) => {
    const rows = await db
      .prepare(
        `SELECT c.*, l.title as listing_title, l.price as listing_price, l.currency as listing_currency, l.images_json as listing_images,
                b.name as buyer_name, s.name as seller_name,
                (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) as last_message,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id != ? AND m.is_read = 0) as unread_count
         FROM conversations c
         JOIN listings l ON l.id = c.listing_id
         JOIN users b ON b.id = c.buyer_id
         JOIN users s ON s.id = c.seller_id
         WHERE c.buyer_id = ? OR c.seller_id = ?
         ORDER BY c.updated_at DESC`
      )
      .all(req.user!.id, req.user!.id, req.user!.id);
    res.json({ conversations: rows });
  });

  app.post('/api/chats/start', requireAuth, async (req: AuthedRequest, res: Response) => {
    const listingId = Number(req.body?.listingId);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      res.status(400).json({ error: 'Некорректное объявление' });
      return;
    }
    const listing = await db.prepare('SELECT id, user_id, title FROM listings WHERE id = ?').get(listingId) as
      | { id: number; user_id: number; title: string }
      | undefined;
    if (!listing) {
      res.status(404).json({ error: 'Объявление не найдено' });
      return;
    }
    if (listing.user_id === req.user!.id) {
      res.status(400).json({ error: 'Нельзя начать чат по собственному объявлению' });
      return;
    }

    let conv = await db
      .prepare('SELECT * FROM conversations WHERE listing_id = ? AND buyer_id = ?')
      .get(listing.id, req.user!.id) as { id: number } | undefined;

    if (!conv) {
      const info = await db
        .prepare('INSERT INTO conversations (listing_id, buyer_id, seller_id) VALUES (?, ?, ?)')
        .run(listing.id, req.user!.id, listing.user_id);
      conv = await db.prepare('SELECT * FROM conversations WHERE id = ?').get(info.lastInsertRowid) as { id: number };
    }
    res.json({ conversation: conv });
  });

  app.get('/api/chats/:id/messages', requireAuth, async (req: AuthedRequest, res: Response) => {
    const convId = Number(req.params.id);
    const conv = await db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as
      | { id: number; buyer_id: number; seller_id: number }
      | undefined;
    if (!conv || (conv.buyer_id !== req.user!.id && conv.seller_id !== req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к переписке' });
      return;
    }
    await db.prepare('UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND sender_id != ?').run(convId, req.user!.id);
    const messages = await db
      .prepare(
        `SELECT m.*, u.name as sender_name
         FROM messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.conversation_id = ?
         ORDER BY m.id ASC`
      )
      .all(convId);
    res.json({ messages });
  });

  app.post('/api/chats/:id/messages', requireAuth, async (req: AuthedRequest, res: Response) => {
    const convId = Number(req.params.id);
    const body = cleanText(req.body?.body, 2000);
    if (!body) {
      res.status(400).json({ error: 'Введите текст сообщения' });
      return;
    }
    const conv = await db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as
      | { id: number; buyer_id: number; seller_id: number; listing_id: number }
      | undefined;
    if (!conv || (conv.buyer_id !== req.user!.id && conv.seller_id !== req.user!.id)) {
      res.status(403).json({ error: 'Нет доступа к переписке' });
      return;
    }

    const info = await db
      .prepare('INSERT INTO messages (conversation_id, sender_id, body) VALUES (?, ?, ?)')
      .run(convId, req.user!.id, body);
    await db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(convId);

    const msg = await db
      .prepare(
        `SELECT m.*, u.name as sender_name
         FROM messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.id = ?`
      )
      .get(info.lastInsertRowid);

    const recipientId = conv.buyer_id === req.user!.id ? conv.seller_id : conv.buyer_id;
    await createNotification(recipientId, 'Новое сообщение в DRUZHBA', `${req.user!.name}: ${body.slice(0, 80)}`, 'chat', convId);

    broadcastToUser(conv.buyer_id, { type: 'chat:message', conversationId: convId, message: msg });
    broadcastToUser(conv.seller_id, { type: 'chat:message', conversationId: convId, message: msg });
    broadcastToUser(recipientId, { type: 'notification' });

    res.status(201).json({ message: msg });
  });

  // --- Advertising Banners ---
  app.get('/api/ads', async (req: Request, res: Response) => {
    const region = cleanText(req.query.region, 40);
    const nowIso = new Date().toISOString();
    const rows = await db
      .prepare(
        `SELECT * FROM ad_banners
         WHERE is_active = 1 AND status = 'active' AND (paid_until IS NULL OR paid_until > ?)
         ORDER BY id DESC`
      )
      .all(nowIso) as Record<string, unknown>[];

    const filtered = rows.filter((r) => !region || region === 'all' || r.region === 'all' || r.region === region);
    res.json({ ads: filtered });
  });

  app.get('/api/ads/mine', requireAuth, async (req: AuthedRequest, res: Response) => {
    const rows = await db.prepare('SELECT * FROM ad_banners WHERE user_id = ? ORDER BY id DESC').all(req.user!.id);
    res.json({ ads: rows });
  });

  app.post('/api/ads/:id/click', async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (Number.isInteger(id) && id > 0) {
      await db.prepare('UPDATE ad_banners SET clicks = clicks + 1 WHERE id = ?').run(id);
    }
    res.json({ ok: true });
  });

  app.post('/api/ads', requireAuth, async (req: AuthedRequest, res: Response) => {
    const companyName = cleanText(req.body?.company_name, 80);
    const title = cleanText(req.body?.title, 120);
    const subtitle = cleanText(req.body?.subtitle, 220);
    const imageUrl = cleanText(req.body?.image_url, 500);
    const targetRaw = cleanText(req.body?.target_url, 300);
    const placement = ['hero_partner', 'catalog_ribbon', 'sidebar_spotlight'].includes(req.body?.placement)
      ? String(req.body.placement)
      : 'catalog_ribbon';
    const region = req.body?.region === 'all' || VALID_REGION_IDS.has(req.body?.region) ? String(req.body.region) : 'all';

    let targetUrl = '#catalog';
    if (targetRaw) {
      if (targetRaw.startsWith('#')) {
        targetUrl = targetRaw;
      } else {
        const checked = normalizeExternalUrl(targetRaw, 'website');
        if (!checked.ok) {
          res.status(400).json({ error: 'Некорректная ссылка перехода (укажите https://...)' });
          return;
        }
        targetUrl = checked.value;
      }
    }

    if (companyName.length < 2 || title.length < 5) {
      res.status(400).json({ error: 'Укажите название компании и рекламный заголовок' });
      return;
    }
    if (!isSafeMediaUrl(imageUrl)) {
      res.status(400).json({ error: 'Некорректный URL изображения баннера' });
      return;
    }

    const info = await db
      .prepare(
        `INSERT INTO ad_banners (user_id, company_name, title, subtitle, image_url, target_url, placement, region, is_active, status, paid_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending_payment', NULL)`
      )
      .run(req.user!.id, companyName, title, subtitle, imageUrl, targetUrl, placement, region);

    const created = await db.prepare('SELECT * FROM ad_banners WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ ad: created });
  });

  app.delete('/api/ads/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = await db.prepare('SELECT user_id FROM ad_banners WHERE id = ?').get(id) as { user_id: number | null } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Баннер не найден' });
      return;
    }
    if (existing.user_id !== req.user!.id && !req.isAdminSession) {
      res.status(403).json({ error: 'Нет прав на удаление' });
      return;
    }
    await db.prepare('DELETE FROM ad_banners WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- Online Payments & Real QR Gateway ---
  app.get('/api/payments/config', async (_req, res) => {
    const cfg = (await getPaymentGatewayConfig());
    res.json({
      stripeEnabled: cfg.stripeEnabled,
      stripeWebhookConfigured: cfg.stripeWebhookConfigured,
      qrGatewayConfigured: cfg.qrGatewayConfigured,
      qrProviderName: cfg.qrProviderName,
      qrMerchantId: cfg.qrMerchantId,
      tariffs: (await getTariffsFromDb(true)),
      methods: cfg.methods,
    });
  });

  app.get('/api/payments/my', requireAuth, async (req: AuthedRequest, res: Response) => {
    const rows = await db
      .prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 60')
      .all(req.user!.id);
    res.json({ payments: rows });
  });

  app.get('/api/payments/:id/status', requireAuth, async (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const row = await db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row || (Number(row.user_id) !== req.user!.id && !req.isAdminSession)) {
      res.status(404).json({ error: 'Платёж не найден' });
      return;
    }
    const cfg = (await getPaymentGatewayConfig());
    let qrSvg = '';
    if (cfg.qrGatewayConfigured && row.qr_payload && row.status === 'pending') {
      try {
        qrSvg = await QRCode.toString(String(row.qr_payload), { type: 'svg', margin: 2, width: 220 });
      } catch {
        qrSvg = '';
      }
    }
    res.json({ payment: row, qrGatewayConfigured: cfg.qrGatewayConfigured, qrSvg });
  });

  app.post('/api/payments/checkout', requireAuth, async (req: AuthedRequest, res: Response) => {
    const planId = String(req.body?.planId || '');
    const targetId = Number(req.body?.targetId);
    const method = ['stripe', 'qr'].includes(req.body?.paymentMethod) ? String(req.body.paymentMethod) : 'qr';

    const tariff = (await getTariffsFromDb(true)).find((t) => t.id === planId);
    if (!tariff || !Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Выберите корректную услугу и объект размещения' });
      return;
    }

    let targetTitle = '';
    if (tariff.targetType === 'ad_banner') {
      const ad = await db.prepare('SELECT user_id, company_name, title FROM ad_banners WHERE id = ?').get(targetId) as
        | { user_id: number; company_name: string; title: string }
        | undefined;
      if (!ad || (ad.user_id !== req.user!.id && !req.isAdminSession)) {
        res.status(403).json({ error: 'Рекламный баннер не найден или не принадлежит вам' });
        return;
      }
      targetTitle = `${ad.company_name} — ${ad.title}`;
    } else if (tariff.targetType === 'shop_pro') {
      const shop = await db.prepare('SELECT owner_id, name FROM shops WHERE id = ?').get(targetId) as
        | { owner_id: number; name: string }
        | undefined;
      if (!shop || (shop.owner_id !== req.user!.id && !req.isAdminSession)) {
        res.status(403).json({ error: 'Страница бизнеса не найдена или не принадлежит вам' });
        return;
      }
      targetTitle = shop.name;
    } else {
      const listing = await db.prepare('SELECT user_id, title, status FROM listings WHERE id = ?').get(targetId) as
        | { user_id: number; title: string; status: string }
        | undefined;
      if (!listing || (listing.user_id !== req.user!.id && !req.isAdminSession)) {
        res.status(403).json({ error: 'Объявление не найдено или не принадлежит вам' });
        return;
      }
      if (listing.status === 'disabled') {
        res.status(403).json({ error: 'Реклама отключена модератором за нарушение правил' });
        return;
      }
      targetTitle = listing.title;
    }

    const referenceCode = `DRZ-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const info = await db
      .prepare(
        `INSERT INTO payments (
           user_id, target_type, target_id, plan_id, tariff_title, target_title,
           amount_kgs, duration_days, payment_method, provider_session_id, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
      )
      .run(
        req.user!.id,
        tariff.targetType,
        targetId,
        tariff.id,
        tariff.ruTitle,
        targetTitle.slice(0, 140),
        tariff.priceKgs,
        tariff.days,
        tariff.priceKgs === 0 ? 'free' : method,
        referenceCode
      );

    const paymentId = Number(info.lastInsertRowid);

    if (tariff.priceKgs === 0) {
      await activatePaymentBenefit(paymentId, 'free', referenceCode);
      const paidRow = await db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
      res.json({ paymentId, mode: 'free_activated', amountKgs: 0, payment: paidRow });
      return;
    }

    const stripe = getStripeClient();
    if (method === 'stripe' && stripe) {
      try {
        const origin = process.env.APP_URL || `${req.protocol}://${req.headers.host}`;
        const session = await stripe.checkout.sessions.create({
          mode: 'payment',
          line_items: [
            {
              price_data: {
                currency: 'kgs',
                product_data: {
                  name: `DRUZHBA · ${tariff.ruTitle}`,
                  description: `${targetTitle} (${tariff.days} дн.)`,
                },
                unit_amount: tariff.priceKgs * 100,
              },
              quantity: 1,
            },
          ],
          metadata: {
            paymentId: String(paymentId),
            targetType: tariff.targetType,
            targetId: String(targetId),
            days: String(tariff.days),
          },
          success_url: `${origin}/?stripe_session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${origin}/?payment_cancelled=1`,
        });

        await db.prepare('UPDATE payments SET provider_session_id = ? WHERE id = ?').run(session.id, paymentId);
        res.json({ paymentId, mode: 'stripe_redirect', checkoutUrl: session.url });
        return;
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Ошибка создания Stripe Checkout сессии',
        });
        return;
      }
    }

    if (method === 'stripe' && !stripe) {
      res.status(503).json({
        error: 'Онлайн-оплата картой (Stripe) ещё не подключена администратором. Выберите QR-оплату или настройте STRIPE_SECRET_KEY.',
      });
      return;
    }

    // QR payment flow — ONLY generate QR SVG when real QR gateway is configured!
    const cfg = (await getPaymentGatewayConfig());
    if (!cfg.qrGatewayConfigured) {
      const pendingPayment = await db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
      res.json({
        paymentId,
        mode: 'qr_awaiting_gateway',
        qrGatewayConfigured: false,
        qrProviderName: cfg.qrProviderName,
        referenceCode,
        amountKgs: tariff.priceKgs,
        payment: pendingPayment,
      });
      return;
    }

    const qrPayload = cfg.qrPayloadTemplate
      .replace(/\{merchantId\}/g, encodeURIComponent(cfg.qrMerchantId))
      .replace(/\{amount\}/g, String(tariff.priceKgs))
      .replace(/\{orderId\}/g, String(paymentId))
      .replace(/\{reference\}/g, encodeURIComponent(referenceCode));

    await db.prepare('UPDATE payments SET qr_payload = ? WHERE id = ?').run(qrPayload, paymentId);
    const qrSvg = await QRCode.toString(qrPayload, { type: 'svg', margin: 2, width: 220 });
    const pendingPayment = await db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);

    res.json({
      paymentId,
      mode: 'qr_ready',
      qrGatewayConfigured: true,
      qrProviderName: cfg.qrProviderName,
      qrMerchantId: cfg.qrMerchantId,
      qrPayload,
      qrSvg,
      referenceCode,
      amountKgs: tariff.priceKgs,
      payment: pendingPayment,
    });
  });

  app.get('/api/payments/verify-stripe', requireAuth, async (req: AuthedRequest, res: Response) => {
    const sessionId = cleanText(req.query.session_id, 200);
    const stripe = getStripeClient();
    if (!stripe || !sessionId) {
      res.status(400).json({ error: 'Stripe не настроен или отсутствует session_id' });
      return;
    }
    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      if (session.payment_status === 'paid') {
        const paymentRow = await db
          .prepare('SELECT id, user_id, amount_kgs FROM payments WHERE provider_session_id = ?')
          .get(sessionId) as { id: number; user_id: number; amount_kgs: number } | undefined;
        if (
          paymentRow &&
          (paymentRow.user_id === req.user!.id || req.isAdminSession) &&
          session.amount_total === paymentRow.amount_kgs * 100
        ) {
          await activatePaymentBenefit(
            paymentRow.id,
            'stripe',
            typeof session.payment_intent === 'string' ? session.payment_intent : session.id
          );
          const updated = await db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentRow.id);
          res.json({ ok: true, paid: true, payment: updated });
          return;
        }
      }
      res.json({ ok: false, paid: false });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Ошибка проверки оплаты' });
    }
  });

  // --- Protected Admin Panel ---
  async function isAdminConfigured(): Promise<{ envConfigured: boolean; dbClaimed: boolean }> {
    const envPass = process.env.ADMIN_PASSCODE?.trim();
    const dbRow = await db.prepare("SELECT value FROM app_settings WHERE key = 'admin_passcode_hash'").get() as
      | { value: string }
      | undefined;
    return { envConfigured: Boolean(envPass), dbClaimed: Boolean(dbRow?.value) };
  }

  app.get('/api/admin/status', async (req: AuthedRequest, res: Response) => {
    const { envConfigured, dbClaimed } = (await isAdminConfigured());
    res.json({
      isAdmin: Boolean(req.isAdminSession),
      needsBootstrap: !envConfigured && !dbClaimed,
      envConfigured,
    });
  });

  app.post('/api/admin/bootstrap', async (req: AuthedRequest, res: Response) => {
    const { envConfigured, dbClaimed } = (await isAdminConfigured());
    if (envConfigured || dbClaimed) {
      res.status(403).json({ error: 'Пароль администратора уже настроен' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 6) {
      res.status(400).json({ error: 'Пароль администратора должен содержать минимум 6 символов' });
      return;
    }
    const hashed = hashPassword(passcode);
    const result = await db
      .prepare("INSERT INTO app_settings (key, value) VALUES ('admin_passcode_hash', ?) ON CONFLICT (key) DO NOTHING")
      .run(hashed);

    if (result.changes === 0) {
      res.status(403).json({ error: 'Пароль администратора уже активирован' });
      return;
    }

    const token = signToken({ uid: req.user?.id || 0, role: 'admin', isAdminSession: true }, 60 * 60 * 12);
    setSessionCookie(res, 'druzhba_admin', token, 60 * 60 * 12);
    res.json({ ok: true, adminToken: token });
  });

  app.post('/api/admin/login', async (req: AuthedRequest, res: Response) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    const envPass = process.env.ADMIN_PASSCODE?.trim();

    let authorized = false;
    if (envPass) {
      const a = Buffer.from(passcode);
      const b = Buffer.from(envPass);
      authorized = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else {
      const dbRow = await db.prepare("SELECT value FROM app_settings WHERE key = 'admin_passcode_hash'").get() as
        | { value: string }
        | undefined;
      if (dbRow?.value) {
        authorized = verifyPassword(passcode, dbRow.value);
      }
    }

    if (!authorized) {
      res.status(401).json({ error: 'Неверный пароль администратора' });
      return;
    }

    const token = signToken({ uid: req.user?.id || 0, role: 'admin', isAdminSession: true }, 60 * 60 * 12);
    setSessionCookie(res, 'druzhba_admin', token, 60 * 60 * 12);
    res.json({ ok: true, adminToken: token });
  });

  app.post('/api/admin/logout', async (_req, res) => {
    clearSessionCookie(res, 'druzhba_admin');
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', requireAdmin, async (_req, res) => {
    const users = await db
      .prepare('SELECT id, name, email, phone, role, region, is_banned, created_at FROM users ORDER BY id DESC')
      .all();
    const listings = await db
      .prepare(
        `SELECT l.*, u.name as seller_name
         FROM listings l
         JOIN users u ON u.id = l.user_id
         ORDER BY l.id DESC`
      )
      .all() as Record<string, unknown>[];
    const shops = await db
      .prepare('SELECT s.*, u.name as owner_name FROM shops s JOIN users u ON u.id = s.owner_id ORDER BY s.id DESC')
      .all();
    const ads = await db.prepare('SELECT * FROM ad_banners ORDER BY id DESC').all();
    const categories = await db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all();
    const tariffs = (await getTariffsFromDb(false));
    const reports = await db
      .prepare(
        `SELECT r.*, l.title as listing_title, u.name as reporter_name
         FROM reports r
         JOIN listings l ON l.id = r.listing_id
         LEFT JOIN users u ON u.id = r.reporter_id
         ORDER BY r.id DESC`
      )
      .all();
    const payments = await db
      .prepare(
        `SELECT p.*, u.name as user_name, u.email as user_email
         FROM payments p
         JOIN users u ON u.id = p.user_id
         ORDER BY p.id DESC LIMIT 120`
      )
      .all();

    const totalRevenueRow = await db
      .prepare("SELECT COALESCE(SUM(amount_kgs), 0) as total, COUNT(*) as cnt FROM payments WHERE status = 'paid'")
      .get() as { total: number; cnt: number };
    const pendingPaymentsRow = await db
      .prepare("SELECT COUNT(*) as cnt FROM payments WHERE status = 'pending'")
      .get() as { cnt: number };
    const totalViewsRow = await db.prepare('SELECT COALESCE(SUM(views), 0) as total FROM listings').get() as { total: number };
    const openReportsRow = await db.prepare("SELECT COUNT(*) as cnt FROM reports WHERE status = 'open'").get() as { cnt: number };
    const revenueByPlan = await db
      .prepare(
        `SELECT plan_id, COALESCE(MAX(NULLIF(tariff_title, '')), plan_id) as tariff_title,
                COUNT(*) as orders, COALESCE(SUM(amount_kgs), 0) as total_kgs
         FROM payments
         WHERE status = 'paid'
         GROUP BY plan_id
         ORDER BY total_kgs DESC`
      )
      .all();

    const cfg = (await getPaymentGatewayConfig());

    res.json({
      stats: {
        usersCount: users.length,
        listingsCount: listings.length,
        shopsCount: shops.length,
        adsCount: ads.length,
        revenueKgs: totalRevenueRow.total,
        paidPaymentsCount: totalRevenueRow.cnt,
        pendingPaymentsCount: pendingPaymentsRow.cnt,
        totalViews: totalViewsRow.total,
        openReportsCount: openReportsRow.cnt,
      },
      users,
      listings: listings.map(formatListingRow),
      shops,
      ads,
      categories,
      tariffs,
      reports,
      payments,
      revenueByPlan,
      gatewayConfig: {
        ...cfg,
        tariffs,
      },
    });
  });

  app.patch('/api/admin/users/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const isBanned = req.body?.is_banned ? 1 : 0;
    const role = req.body?.role === 'admin' ? 'admin' : 'user';
    await db.prepare('UPDATE users SET is_banned = ?, role = ? WHERE id = ?').run(isBanned, role, id);
    res.json({ ok: true });
  });

  app.patch('/api/admin/listings/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = await db.prepare('SELECT * FROM listings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Реклама не найдена' });
      return;
    }
    const status = ['active', 'pending_payment', 'moderation', 'disabled', 'archived'].includes(req.body?.status)
      ? String(req.body.status)
      : String(existing.status);
    const moderationNote =
      req.body?.moderation_note !== undefined
        ? cleanText(req.body.moderation_note, 400)
        : String(existing.moderation_note || '');

    const isDisabling = status === 'disabled';
    const isVip = isDisabling ? 0 : req.body?.is_vip !== undefined ? (req.body.is_vip ? 1 : 0) : Number(existing.is_vip);
    const isPromoted = isDisabling
      ? 0
      : req.body?.is_promoted !== undefined
        ? req.body.is_promoted
          ? 1
          : 0
        : Number(existing.is_promoted);
    const isHighlighted = isDisabling
      ? 0
      : req.body?.is_highlighted !== undefined
        ? req.body.is_highlighted
          ? 1
          : 0
        : Number(existing.is_highlighted);
    const isHomeFeatured = isDisabling
      ? 0
      : req.body?.is_home_featured !== undefined
        ? req.body.is_home_featured
          ? 1
          : 0
        : Number(existing.is_home_featured);

    const vipUntil = isVip ? new Date(Date.now() + 30 * 86400_000).toISOString() : null;
    const promotedUntil = isPromoted ? new Date(Date.now() + 7 * 86400_000).toISOString() : null;
    const highlightedUntil = isHighlighted ? new Date(Date.now() + 14 * 86400_000).toISOString() : null;
    const homeUntil = isHomeFeatured ? new Date(Date.now() + 14 * 86400_000).toISOString() : null;

    await db.prepare(
      `UPDATE listings
       SET status = ?, moderation_note = ?, is_vip = ?, vip_until = ?, is_promoted = ?, promoted_until = ?,
           is_highlighted = ?, highlighted_until = ?, is_home_featured = ?, home_featured_until = ?
       WHERE id = ?`
    ).run(
      status,
      moderationNote,
      isVip,
      vipUntil,
      isPromoted,
      promotedUntil,
      isHighlighted,
      highlightedUntil,
      isHomeFeatured,
      homeUntil,
      id
    );

    if (isDisabling) {
      await createNotification(
        Number(existing.user_id),
        'Реклама отключена модератором',
        `Объявление «${String(existing.title)}» отключено за нарушение правил. ${moderationNote || ''}`.trim(),
        'my_ads',
        id
      );
      broadcastToUser(Number(existing.user_id), { type: 'notification' });
    }

    res.json({ ok: true });
  });

  app.delete('/api/admin/listings/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    await db.prepare('DELETE FROM listings WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  app.patch('/api/admin/shops/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const isVerified = req.body?.is_verified ? 1 : 0;
    await db.prepare('UPDATE shops SET is_verified = ? WHERE id = ?').run(isVerified, id);
    res.json({ ok: true });
  });

  app.post('/api/admin/categories', requireAdmin, async (req: Request, res: Response) => {
    const id = cleanText(req.body?.id, 40)
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_');
    const ru = cleanText(req.body?.ru, 60);
    const ky = cleanText(req.body?.ky, 60) || ru;
    const icon = cleanText(req.body?.icon, 30) || 'Tag';

    if (!id || !ru) {
      res.status(400).json({ error: 'Укажите код (латиницей) и название категории' });
      return;
    }
    const maxOrder = (await db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM categories').get() as { m: number }).m;
    await db.prepare(
      `INSERT INTO categories (id, ru, ky, icon, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT (id) DO UPDATE SET ru = excluded.ru, ky = excluded.ky, icon = excluded.icon,
         sort_order = excluded.sort_order, is_active = 1`
    ).run(
      id,
      ru,
      ky,
      icon,
      maxOrder + 1
    );
    res.status(201).json({ ok: true });
  });

  app.patch('/api/admin/categories/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = cleanText(req.params.id, 40);
    const existing = await db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Категория не найдена' });
      return;
    }
    const ru = cleanText(req.body?.ru, 60) || String(existing.ru);
    const ky = cleanText(req.body?.ky, 60) || String(existing.ky);
    const isActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : Number(existing.is_active);
    await db.prepare('UPDATE categories SET ru = ?, ky = ?, is_active = ? WHERE id = ?').run(ru, ky, isActive, id);
    res.json({ ok: true });
  });

  app.patch('/api/admin/tariffs/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = cleanText(req.params.id, 40);
    const existing = await db.prepare('SELECT * FROM tariffs WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Тариф не найден' });
      return;
    }
    const priceKgs = req.body?.priceKgs !== undefined ? Math.max(0, Math.round(Number(req.body.priceKgs))) : Number(existing.price_kgs);
    const days = req.body?.days !== undefined ? Math.max(1, Math.round(Number(req.body.days))) : Number(existing.days);
    const ruTitle = cleanText(req.body?.ruTitle, 100) || String(existing.ru_title);
    const kyTitle = cleanText(req.body?.kyTitle, 100) || String(existing.ky_title);
    const ruDesc = req.body?.ruDesc !== undefined ? cleanText(req.body.ruDesc, 300) : String(existing.ru_desc);
    const kyDesc = req.body?.kyDesc !== undefined ? cleanText(req.body.kyDesc, 300) : String(existing.ky_desc);
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : Number(existing.is_active);

    if (!Number.isFinite(priceKgs) || !Number.isFinite(days)) {
      res.status(400).json({ error: 'Укажите корректную цену и срок (дней)' });
      return;
    }

    await db.prepare(
      `UPDATE tariffs
       SET price_kgs = ?, days = ?, ru_title = ?, ky_title = ?, ru_desc = ?, ky_desc = ?, is_active = ?
       WHERE id = ?`
    ).run(priceKgs, days, ruTitle, kyTitle, ruDesc, kyDesc, isActive, id);

    res.json({ ok: true });
  });

  app.post('/api/admin/tariffs', requireAdmin, async (req: Request, res: Response) => {
    const id = cleanText(req.body?.id, 40)
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_');
    const targetType = cleanText(req.body?.targetType, 40);
    const days = Math.max(1, Math.round(Number(req.body?.days || 7)));
    const priceKgs = Math.max(0, Math.round(Number(req.body?.priceKgs || 0)));
    const ruTitle = cleanText(req.body?.ruTitle, 100);
    const kyTitle = cleanText(req.body?.kyTitle, 100) || ruTitle;
    const ruDesc = cleanText(req.body?.ruDesc, 300);
    const kyDesc = cleanText(req.body?.kyDesc, 300) || ruDesc;

    if (!id || !ruTitle || !targetType) {
      res.status(400).json({ error: 'Заполните код, тип и название тарифа' });
      return;
    }
    const maxOrder = (await db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM tariffs').get() as { m: number }).m;
    await db.prepare(
      `INSERT INTO tariffs
       (id, target_type, days, price_kgs, ru_title, ky_title, ru_desc, ky_desc, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT (id) DO UPDATE SET target_type = excluded.target_type, days = excluded.days,
         price_kgs = excluded.price_kgs, ru_title = excluded.ru_title, ky_title = excluded.ky_title,
         ru_desc = excluded.ru_desc, ky_desc = excluded.ky_desc, is_active = 1, sort_order = excluded.sort_order`
    ).run(id, targetType, days, priceKgs, ruTitle, kyTitle, ruDesc, kyDesc, maxOrder + 1);
    res.status(201).json({ ok: true });
  });

  app.post('/api/admin/payments/:id/verify', requireAdmin, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const txRef = cleanText(req.body?.txRef, 80);
    if (!Number.isInteger(id) || id <= 0 || txRef.length < 3) {
      res.status(400).json({ error: 'Укажите номер банковского перевода для подтверждения' });
      return;
    }
    const existing = await db.prepare('SELECT id, status FROM payments WHERE id = ?').get(id) as
      | { id: number; status: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Заказ не найден' });
      return;
    }
    await activatePaymentBenefit(id, 'admin_verified', txRef);
    res.json({ ok: true });
  });

  app.patch('/api/admin/payment-settings', requireAdmin, async (req: Request, res: Response) => {
    const qrProviderName = cleanText(req.body?.qrProviderName, 80);
    const qrMerchantId = cleanText(req.body?.qrMerchantId, 80);
    const qrPayloadTemplate = cleanText(req.body?.qrPayloadTemplate, 250);

    if (qrProviderName) await setSetting('qr_provider_name', qrProviderName);
    await setSetting('qr_merchant_id', qrMerchantId);
    if (qrPayloadTemplate) await setSetting('qr_payload_template', qrPayloadTemplate);

    res.json({ ok: true, gatewayConfig: (await getPaymentGatewayConfig()) });
  });

  app.patch('/api/admin/reports/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const status = ['open', 'resolved', 'dismissed'].includes(req.body?.status) ? String(req.body.status) : 'resolved';
    await db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(status, id);
    res.json({ ok: true });
  });

  app.post('/api/admin/ads', requireAdmin, async (req: Request, res: Response) => {
    const companyName = cleanText(req.body?.company_name, 80);
    const title = cleanText(req.body?.title, 120);
    const subtitle = cleanText(req.body?.subtitle, 220);
    const imageUrl = cleanText(req.body?.image_url, 500);
    const targetUrl = cleanText(req.body?.target_url, 300) || '#catalog';
    const placement = ['hero_partner', 'catalog_ribbon', 'sidebar_spotlight'].includes(req.body?.placement)
      ? String(req.body.placement)
      : 'catalog_ribbon';
    const region = req.body?.region === 'all' || VALID_REGION_IDS.has(req.body?.region) ? String(req.body.region) : 'all';

    if (!companyName || !title) {
      res.status(400).json({ error: 'Заполните название компании и заголовок' });
      return;
    }
    if (!isSafeMediaUrl(imageUrl)) {
      res.status(400).json({ error: 'Некорректная ссылка на изображение' });
      return;
    }
    const untilIso = new Date(Date.now() + 30 * 86400_000).toISOString();
    const info = await db
      .prepare(
        `INSERT INTO ad_banners (company_name, title, subtitle, image_url, target_url, placement, region, is_active, status, paid_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'active', ?)`
      )
      .run(companyName, title, subtitle, imageUrl, targetUrl, placement, region, untilIso);

    const ad = await db.prepare('SELECT * FROM ad_banners WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ ad });
  });

  app.patch('/api/admin/ads/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = await db.prepare('SELECT * FROM ad_banners WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Баннер не найден' });
      return;
    }
    const status = ['active', 'pending_payment', 'disabled'].includes(req.body?.status)
      ? String(req.body.status)
      : req.body?.is_active
        ? 'active'
        : 'disabled';
    const isActive = status === 'active' ? 1 : 0;
    const placement = ['hero_partner', 'catalog_ribbon', 'sidebar_spotlight'].includes(req.body?.placement)
      ? String(req.body.placement)
      : String(existing.placement || 'catalog_ribbon');
    const moderationNote =
      req.body?.moderation_note !== undefined
        ? cleanText(req.body.moderation_note, 300)
        : String(existing.moderation_note || '');
    const untilIso = isActive ? new Date(Date.now() + 30 * 86400_000).toISOString() : null;

    await db.prepare(
      'UPDATE ad_banners SET is_active = ?, status = ?, placement = ?, moderation_note = ?, paid_until = COALESCE(paid_until, ?) WHERE id = ?'
    ).run(isActive, status, placement, moderationNote, untilIso, id);

    if (status === 'disabled' && existing.user_id) {
      await createNotification(
        Number(existing.user_id),
        'Баннер отключён модератором',
        `Рекламный баннер «${String(existing.title)}» отключён. ${moderationNote}`.trim(),
        'my_ads',
        null
      );
      broadcastToUser(Number(existing.user_id), { type: 'notification' });
    }
    res.json({ ok: true });
  });

  app.delete('/api/admin/ads/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    await db.prepare('DELETE FROM ad_banners WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Errors from async handlers (database, storage) end up here
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('DRUZHBA API error:', err);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Внутренняя ошибка сервера. Попробуйте ещё раз.' });
  });

  return app;
}