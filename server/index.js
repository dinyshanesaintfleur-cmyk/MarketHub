import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { DatabaseSync } from 'node:sqlite';
import { createPostgresDatabase } from './postgres-database.js';
import { assertPostgresRuntimeRole, assertPostgresSchema } from './postgres-schema.js';
import { assertProductionConfig } from './production-config.js';
import { sendPasswordResetEmail } from './email.js';
import { loadSecretFiles } from './secrets.js';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Accept previous secret names during a rolling deployment.
for (const suffix of ['RUNTIME_DATABASE_URL', 'SUPABASE_PROJECT_REF', 'UPLOAD_DIR', 'COOKIE_SAMESITE']) {
  const current = `RINIVO_${suffix}`;
  const legacy = `MARKETHUB_${suffix}`;
  if (!process.env[current] && process.env[legacy]) process.env[current] = process.env[legacy];
}
loadSecretFiles();

const scrypt = promisify(scryptCallback);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dataDir = path.join(root, 'data');
const uploadDir = process.env.RINIVO_UPLOAD_DIR || path.join(dataDir, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

function getMessageKey() {
  if (!process.env.MESSAGE_ENCRYPTION_KEY) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('MESSAGE_ENCRYPTION_KEY must be configured in production.');
    }
    const key = randomBytes(32).toString('base64');
    const envFile = path.join(root, '.env');
    const contents = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
    if (!/^MESSAGE_ENCRYPTION_KEY=/m.test(contents)) {
      fs.appendFileSync(envFile, `${contents.endsWith('\n') || !contents ? '' : '\n'}MESSAGE_ENCRYPTION_KEY=${key}\n`, { mode: 0o600 });
    }
    process.env.MESSAGE_ENCRYPTION_KEY = key;
  }
  const key = Buffer.from(process.env.MESSAGE_ENCRYPTION_KEY, 'base64');
  if (key.length !== 32) throw new Error('MESSAGE_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  return key;
}

const messageKey = getMessageKey();
const databaseUrl = process.env.RINIVO_RUNTIME_DATABASE_URL || process.env.DATABASE_URL;
const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 4174);
const host = process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1');
const sessionDays = 7;
const sessionCookie = 'mh_session';
const allowedOrigins = new Set(
  (process.env.APP_ORIGINS || (production ? '' : 'http://localhost:4175,http://127.0.0.1:4175,capacitor://localhost,https://localhost'))
    .split(',').map((value) => value.trim()).filter(Boolean),
);
if (production) {
  const productionConfig = assertProductionConfig(process.env, databaseUrl, port);
  allowedOrigins.add(productionConfig.publicOrigin);
}

const usePostgres = Boolean(databaseUrl);
const crossSiteCookies = production || String(process.env.RINIVO_COOKIE_SAMESITE || '').toLowerCase() === 'none';
let db;
if (usePostgres) {
  db = await createPostgresDatabase(databaseUrl, process.env.PG_POOL_MAX);
  try {
    await assertPostgresSchema(db);
    if (production) await assertPostgresRuntimeRole(db);
  } catch (error) {
    await db.close();
    throw error;
  }
  const role = !production ? await db.prepare(`
    SELECT r.rolsuper AS is_superuser, r.rolbypassrls AS bypasses_rls
    FROM pg_roles r WHERE r.rolname = current_user
  `).get() : null;
  if (!production && (role?.is_superuser || role?.bypasses_rls)) {
    process.stderr.write('SECURITY WARNING: database role bypasses RLS; server-side authorization is mandatory.\n');
  }
} else {
const legacyDbPath = path.join(dataDir, 'markethub.sqlite');
const dbPath = process.env.DATABASE_PATH || (fs.existsSync(legacyDbPath) ? legacyDbPath : path.join(dataDir, 'rinivo.sqlite'));
fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    country TEXT NOT NULL,
    account_type TEXT NOT NULL DEFAULT 'buyer' CHECK(account_type IN ('buyer','seller')),
    discoverable INTEGER NOT NULL DEFAULT 1 CHECK(discoverable IN (0,1)),
    show_country INTEGER NOT NULL DEFAULT 1 CHECK(show_country IN (0,1)),
    message_permission TEXT NOT NULL DEFAULT 'everyone' CHECK(message_permission IN ('everyone','following','nobody')),
    theme TEXT NOT NULL DEFAULT 'classic' CHECK(theme IN ('classic','blue')),
    last_seen_at TEXT,
    created_at TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    used_at TEXT
  );
  CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx ON password_reset_tokens(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS password_reset_tokens_expiry_idx ON password_reset_tokens(expires_at);
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL CHECK(price > 0),
    currency TEXT NOT NULL,
    city TEXT NOT NULL,
    country TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS products_created_idx ON products(created_at DESC);
  CREATE INDEX IF NOT EXISTS products_country_idx ON products(country);
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    order_code TEXT NOT NULL UNIQUE,
    product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
    seller_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    buyer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    seller_name TEXT NOT NULL,
    product_title TEXT NOT NULL,
    product_category TEXT NOT NULL,
    unit_price REAL NOT NULL CHECK(unit_price > 0),
    currency TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 99),
    subtotal REAL NOT NULL CHECK(subtotal >= 0),
    buyer_name TEXT NOT NULL,
    buyer_email TEXT NOT NULL DEFAULT '',
    buyer_phone TEXT NOT NULL,
    buyer_country TEXT NOT NULL,
    buyer_city TEXT NOT NULL,
    delivery_address TEXT NOT NULL DEFAULT '',
    fulfillment_method TEXT NOT NULL CHECK(fulfillment_method IN ('pickup','delivery')),
    buyer_note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','preparing','ready','completed','rejected','cancelled')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    external_platform TEXT NOT NULL DEFAULT '',
    external_order_id TEXT NOT NULL DEFAULT '',
    integration_status TEXT NOT NULL DEFAULT 'not_connected' CHECK(integration_status IN ('not_connected','queued','synced','failed'))
  );
  CREATE INDEX IF NOT EXISTS orders_seller_created_idx ON orders(seller_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS orders_buyer_created_idx ON orders(buyer_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS orders_integration_status_idx ON orders(integration_status, created_at);
  CREATE TABLE IF NOT EXISTS follows (
    follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    followed_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY(follower_id, followed_id),
    CHECK(follower_id <> followed_id)
  );
  CREATE TABLE IF NOT EXISTS product_favorites (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY(user_id, product_id)
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    participant_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    participant_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE(participant_a, participant_b),
    CHECK(participant_a < participant_b)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ciphertext TEXT NOT NULL,
    iv TEXT NOT NULL,
    auth_tag TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages(conversation_id, created_at);
  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    caption TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS posts_created_idx ON posts(created_at DESC);
  CREATE TABLE IF NOT EXISTS post_likes (
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY(post_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS post_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS post_comments_idx ON post_comments(post_id, created_at);
  CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    caption TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS stories_expiry_idx ON stories(expires_at DESC);
`);
const userColumns = new Set(db.prepare('PRAGMA table_info(users)').all().map((column) => column.name));
if (!userColumns.has('account_type')) {
  db.exec("ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'buyer' CHECK(account_type IN ('buyer','seller'))");
}
if (!userColumns.has('discoverable')) {
  db.exec('ALTER TABLE users ADD COLUMN discoverable INTEGER NOT NULL DEFAULT 1 CHECK(discoverable IN (0,1))');
}
if (!userColumns.has('show_country')) {
  db.exec('ALTER TABLE users ADD COLUMN show_country INTEGER NOT NULL DEFAULT 1 CHECK(show_country IN (0,1))');
}
if (!userColumns.has('message_permission')) {
  db.exec("ALTER TABLE users ADD COLUMN message_permission TEXT NOT NULL DEFAULT 'everyone' CHECK(message_permission IN ('everyone','following','nobody'))");
}
if (!userColumns.has('last_seen_at')) {
  db.exec('ALTER TABLE users ADD COLUMN last_seen_at TEXT');
}
if (!userColumns.has('theme')) {
  db.exec("ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'classic' CHECK(theme IN ('classic','blue'))");
}
db.prepare("UPDATE users SET account_type = 'seller' WHERE is_demo = 1").run();
db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function encryptMessage(plainText) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', messageKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

function decryptMessage(message) {
  const decipher = createDecipheriv('aes-256-gcm', messageKey, Buffer.from(message.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(message.auth_tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(message.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${Buffer.from(derived).toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [algorithm, saltText, hashText] = String(stored).split('$');
  if (algorithm !== 'scrypt' || !saltText || !hashText) return false;
  const expected = Buffer.from(hashText, 'base64');
  const derived = Buffer.from(await scrypt(password, Buffer.from(saltText, 'base64'), expected.length));
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

function cleanText(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    displayName: row.display_name,
    country: row.country,
    accountType: row.account_type || 'buyer',
    createdAt: row.created_at,
    isDemo: Boolean(row.is_demo),
    ...(row.email ? { email: row.email } : {}),
  };
}

function privacySettings(row) {
  return {
    discoverable: row.discoverable !== 0,
    showCountry: row.show_country !== 0,
    messagePermission: ['everyone', 'following', 'nobody'].includes(row.message_permission)
      ? row.message_permission : 'everyone',
    theme: row.theme === 'blue' ? 'blue' : 'classic',
  };
}

async function productView(row, viewerId) {
  const following = viewerId
    ? Boolean((await db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followed_id = ?').get(viewerId, row.seller_id)))
    : false;
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    price: row.price,
    currency: row.currency,
    city: row.city,
    country: row.country,
    description: row.description,
    image: row.image_url,
    seller: row.seller_name,
    sellerId: row.seller_id,
    verified: false,
    isDemo: Boolean(row.is_demo),
    badge: row.is_demo ? 'Exemple' : 'Annonce',
    color: 'sand',
    isFollowing: following,
    createdAt: row.created_at,
  };
}

function orderView(row) {
  return {
    id: row.id,
    orderCode: row.order_code,
    productId: row.product_id,
    sellerId: row.seller_id,
    sellerName: row.seller_name,
    productTitle: row.product_title,
    productCategory: row.product_category,
    unitPrice: Number(row.unit_price),
    currency: row.currency,
    quantity: Number(row.quantity),
    subtotal: Number(row.subtotal),
    buyerId: row.buyer_id,
    buyerName: row.buyer_name,
    buyerEmail: row.buyer_email,
    buyerPhone: row.buyer_phone,
    buyerCountry: row.buyer_country,
    buyerCity: row.buyer_city,
    deliveryAddress: row.delivery_address,
    fulfillmentMethod: row.fulfillment_method,
    buyerNote: row.buyer_note,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    externalPlatform: row.external_platform,
    externalOrderId: row.external_order_id,
    integrationStatus: row.integration_status,
  };
}

async function seedLocalDemo() {
  if (usePostgres || production || (await db.prepare('SELECT COUNT(*) AS n FROM products').get()).n > 0) return;
  const demoPasswordHash = await hashPassword(randomBytes(32).toString('base64'));
  const sellers = [
    { id: 'demo-atelier-lakay', email: 'demo-atelier-lakay@rinivo.invalid', display: 'Atelier Lakay', country: 'Haïti' },
    { id: 'demo-maison-miro', email: 'demo-maison-miro@rinivo.invalid', display: 'Maison Miro', country: 'France' },
    { id: 'demo-soundline', email: 'demo-soundline@rinivo.invalid', display: 'Soundline', country: 'États-Unis' },
    { id: 'demo-naya-nature', email: 'demo-naya-nature@rinivo.invalid', display: 'Naya Nature', country: 'Canada' },
    { id: 'demo-ti-kreyasyon', email: 'demo-ti-kreyasyon@rinivo.invalid', display: 'Ti Kreyasyon', country: 'Haïti' },
    { id: 'demo-taller-forma', email: 'demo-taller-forma@rinivo.invalid', display: 'Taller Forma', country: 'République dominicaine' },
  ];
  const addUser = db.prepare('INSERT OR IGNORE INTO users(id,email,display_name,password_hash,country,created_at,is_demo) VALUES(?,?,?,?,?,?,1)');
  for (const seller of sellers) addUser.run(seller.id, seller.email, seller.display, demoPasswordHash, seller.country, new Date().toISOString());
  const sample = [
    ['demo-atelier-lakay','Sac tissé Soleil','Mode',48,'USD','Port-au-Prince','Haïti','https://images.unsplash.com/photo-1590874103328-eac38a683ce7?auto=format&fit=crop&w=900&q=85','Fait main'],
    ['demo-maison-miro','Lampe en céramique','Maison',72,'EUR','Marseille','France','https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=85','Pièce unique'],
    ['demo-soundline','Casque Studio One','Électronique',89,'USD','Miami','États-Unis','https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=85','Très bon état'],
    ['demo-naya-nature','Huile de karité pure','Beauté',18,'CAD','Montréal','Canada','https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=900&q=85','Naturel'],
    ['demo-ti-kreyasyon','Boucles d’oreilles Lalin','Artisanat',34,'USD','Cap-Haïtien','Haïti','https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=900&q=85','Fait main'],
    ['demo-taller-forma','Vase Terre rouge','Maison',55,'DOP','Santo Domingo','République dominicaine','https://images.unsplash.com/photo-1578500494198-246f612d3b3d?auto=format&fit=crop&w=900&q=85','Nouveau'],
  ];
  const addProduct = db.prepare('INSERT INTO products(id,seller_id,title,category,price,currency,city,country,description,image_url,created_at,is_demo) VALUES(?,?,?,?,?,?,?,?,?,?,?,1)');
  for (const p of sample) {
    addProduct.run(randomUUID(), p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[8], p[7], new Date().toISOString());
  }
}

await seedLocalDemo();
if (!usePostgres) await db.prepare("UPDATE users SET account_type = 'seller' WHERE is_demo = 1").run();
if (usePostgres) {
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}

async function seedLocalSocialDemo() {
  if (usePostgres || production) return;
  const now = Date.now();
  const postSeeds = [
    ['demo-post-lakay', 'demo-atelier-lakay', 'Une nouvelle pièce tissée à la main, inspirée par les couleurs de notre île. Chaque sac est créé lentement, avec soin. 🌿', 'https://images.unsplash.com/photo-1590874103328-eac38a683ce7?auto=format&fit=crop&w=1100&q=85', new Date(now - 18 * 60000).toISOString()],
    ['demo-post-miro', 'demo-maison-miro', 'Un coin de lumière douce pour les soirées tranquilles. La lampe en céramique est disponible sur ma boutique.', 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=1100&q=85', new Date(now - 2 * 3600000).toISOString()],
    ['demo-post-naya', 'demo-naya-nature', 'Nos soins naturels arrivent à Montréal. Merci à la communauté pour votre accueil !', 'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=1100&q=85', new Date(now - 5 * 3600000).toISOString()],
  ];
  const insertPost = db.prepare('INSERT OR IGNORE INTO posts(id,user_id,caption,image_url,created_at) VALUES(?,?,?,?,?)');
  for (const post of postSeeds) insertPost.run(...post);
  if ((await db.prepare('SELECT COUNT(*) AS n FROM post_comments').get()).n === 0) {
    const insertComment = db.prepare('INSERT INTO post_comments(id,post_id,user_id,text,created_at) VALUES(?,?,?,?,?)');
    insertComment.run(randomUUID(), 'demo-post-lakay', 'demo-ti-kreyasyon', 'Les couleurs sont magnifiques !', new Date(now - 12 * 60000).toISOString());
    insertComment.run(randomUUID(), 'demo-post-lakay', 'demo-naya-nature', 'Très belle création ✨', new Date(now - 8 * 60000).toISOString());
  }
  if ((await db.prepare('SELECT COUNT(*) AS n FROM stories WHERE expires_at > ?').get(new Date(now).toISOString())).n === 0) {
    // Expired demo stories keep their fixed seed IDs; clear only demo rows before reseeding.
    await db.prepare('DELETE FROM stories WHERE is_demo = 1 AND expires_at <= ?').run(new Date(now).toISOString());
    const insertStory = db.prepare('INSERT INTO stories(id,user_id,caption,image_url,created_at,expires_at,is_demo) VALUES(?,?,?,?,?,?,1)');
    const stories = [
      ['demo-story-lakay','demo-atelier-lakay','Dans l’atelier ce matin','https://images.unsplash.com/photo-1452860606245-08befc0ff44b?auto=format&fit=crop&w=900&q=85'],
      ['demo-story-miro','demo-maison-miro','La lumière de Marseille','https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=900&q=85'],
      ['demo-story-naya','demo-naya-nature','Un moment pour soi','https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=900&q=85'],
      ['demo-story-taller','demo-taller-forma','Terre et artisanat','https://images.unsplash.com/photo-1578500494198-246f612d3b3d?auto=format&fit=crop&w=900&q=85'],
    ];
    for (const [id,userId,caption,imageUrl] of stories) {
      insertStory.run(id,userId,caption,imageUrl,new Date(now).toISOString(),new Date(now + 86400000).toISOString());
    }
  }
}

await seedLocalSocialDemo();

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  hsts: production ? undefined : false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://images.unsplash.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'", ...allowedOrigins],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
}));

app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (origin && !allowedOrigins.has(origin)) return res.status(403).json({ error: 'Origine non autorisée.' });
  if (origin) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Credentials', 'true');
    res.set('Access-Control-Allow-Headers', 'Content-Type, X-Rinivo-Request, X-Markethub-Request');
    res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.vary('Origin');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use((req, res, next) => {
  if (production && !req.secure) return res.status(426).json({ error: 'Cette application exige une connexion HTTPS.' });
  next();
});
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (req) => !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method),
  message: { error: 'Trop d’actions en peu de temps. Réessaie dans quelques minutes.' },
});
const orderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
const postUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Trop de publications avec média en peu de temps. Réessaie plus tard.' },
});
app.use('/api', writeLimiter);
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return mutationGuard(req, res, next);
  next();
});
// Large base64 videos are rate-limited before JSON parsing to bound CPU and memory use.
app.use('/api', (req, res, next) => {
  if (req.method === 'POST' && req.originalUrl.split('?')[0] === '/api/posts') {
    return postUploadLimiter(req, res, next);
  }
  next();
});
app.use((req, res, next) => express.json({
  // A base64 MP4 needs roughly one third more space than the original file.
  limit: req.method === 'POST' && req.path === '/api/posts' ? '36mb' : '3mb',
  strict: true,
})(req, res, next));
app.use('/uploads', express.static(uploadDir, { fallthrough: true, index: false, maxAge: production ? '1h' : 0 }));

function mutationGuard(req, res, next) {
  if (req.get('Origin') && !allowedOrigins.has(req.get('Origin'))) return res.status(403).json({ error: 'Origine non autorisée.' });
  if (req.get('X-Rinivo-Request') !== '1' && req.get('X-Markethub-Request') !== '1') return res.status(403).json({ error: 'Requête non autorisée.' });
  next();
}

function cookieValue(req, name) {
  const prefix = `${name}=`;
  const item = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix));
  return item ? item.slice(prefix.length) : '';
}

function setSessionCookie(res, token) {
  const sameSite = crossSiteCookies ? 'None' : 'Lax';
  const secure = crossSiteCookies ? '; Secure' : '';
  res.append('Set-Cookie', `${sessionCookie}=${token}; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=${sessionDays * 86400}${secure}`);
}

function clearSessionCookie(res) {
  res.append('Set-Cookie', `${sessionCookie}=; HttpOnly; SameSite=${crossSiteCookies ? 'None' : 'Lax'}; Path=/; Max-Age=0${crossSiteCookies ? '; Secure' : ''}`);
}

app.use('/api', async (req, _res, next) => {
  const token = cookieValue(req, sessionCookie);
  if (token) {
    const tokenHash = hashToken(token);
    const session = (await db.prepare(`SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?`)
      .get(tokenHash, new Date().toISOString()));
    if (session) {
      req.user = session;
      req.tokenHash = tokenHash;
    }
  }
  next();
});

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Connecte-toi pour continuer.' });
  next();
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Réessaie dans quelques minutes.' },
});

const passwordResetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Trop de demandes de récupération. Réessaie dans quelques minutes.' },
});

const passwordResetCompleteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Demande un nouveau lien dans quelques minutes.' },
});

app.get('/api/health', async (_req, res, next) => {
  try {
    if (usePostgres) await db.prepare('SELECT 1 AS ok').get();
    res.json({ ok: true, database: usePostgres ? 'postgres' : 'sqlite' });
  } catch (error) {
    next(error);
  }
});
app.get('/api/session', async (req, res) => {
  if (!req.user) return res.json({ user: null, following: [], favorites: [] });
  const following = (await db.prepare('SELECT followed_id FROM follows WHERE follower_id = ?').all(req.user.id)).map((row) => row.followed_id);
  const favorites = (await db.prepare('SELECT product_id FROM product_favorites WHERE user_id = ?').all(req.user.id)).map((row) => row.product_id);
  res.json({ user: publicUser(req.user), following, favorites, settings: privacySettings(req.user) });
});

app.post('/api/presence', requireAuth, async (req, res, next) => {
  try {
    const lastSeenAt = new Date().toISOString();
    await db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(lastSeenAt, req.user.id);
    res.json({ lastSeenAt });
  } catch (error) {
    next(error);
  }
});

app.post('/api/register', authLimiter, async (req, res, next) => {
  try {
    const email = cleanText(req.body?.email, 254).toLowerCase();
    const displayName = cleanText(req.body?.displayName, 60);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const country = cleanText(req.body?.country, 80);
    const accountType = cleanText(req.body?.accountType, 16);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Adresse e-mail invalide.' });
    if (Array.from(password).length < 12 || password.length > 128) return res.status(400).json({ error: 'Utilise un mot de passe de 12 à 128 caractères.' });
    if (!displayName || !country) return res.status(400).json({ error: 'Le nom et le pays sont obligatoires.' });
    if (!['buyer', 'seller'].includes(accountType)) return res.status(400).json({ error: 'Choisis un compte utilisateur ou vendeur.' });
    const user = { id: randomUUID(), email, displayName, country, accountType, createdAt: new Date().toISOString() };
    const passwordHash = await hashPassword(password);
    try {
      (await db.prepare('INSERT INTO users(id,email,display_name,password_hash,country,account_type,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(user.id, email, displayName, passwordHash, country, accountType, user.createdAt));
    } catch (error) {
      if (error.code === '23505' || String(error.message).includes('UNIQUE')) return res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée.' });
      throw error;
    }
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + sessionDays * 86400000).toISOString();
    (await db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(tokenHash, user.id, expiresAt));
    setSessionCookie(res, token);
    res.status(201).json({ user: { id: user.id, displayName, email, country, accountType, createdAt: user.createdAt, isDemo: false }, following: [], favorites: [], settings: { discoverable: true, showCountry: true, messagePermission: 'everyone', theme: 'classic' } });
  } catch (error) { next(error); }
});

app.post('/api/login', authLimiter, async (req, res, next) => {
  try {
    const email = cleanText(req.body?.email, 254).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const user = (await db.prepare('SELECT * FROM users WHERE email = ?').get(email));
    if (!user || user.is_demo || !(await verifyPassword(password, user.password_hash))) {
      return res.status(401).json({ error: 'Adresse e-mail ou mot de passe incorrect.' });
    }
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + sessionDays * 86400000).toISOString();
    (await db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(tokenHash, user.id, expiresAt));
    setSessionCookie(res, token);
    const following = (await db.prepare('SELECT followed_id FROM follows WHERE follower_id = ?').all(user.id)).map((row) => row.followed_id);
    const favorites = (await db.prepare('SELECT product_id FROM product_favorites WHERE user_id = ?').all(user.id)).map((row) => row.product_id);
    res.json({ user: publicUser(user), following, favorites, settings: privacySettings(user) });
  } catch (error) { next(error); }
});

const passwordRecoveryAcknowledgement = 'Si un compte Rinivo correspond à cette adresse, un lien de récupération sera envoyé.';
const passwordRecoveryDevelopmentNotice = 'Cette version de test n’envoie pas de courriel. Si l’adresse correspond à un compte ici, ouvre le lien de récupération ci-dessous.';

app.post('/api/forgot-password', passwordResetRequestLimiter, async (req, res, next) => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  const emailConfigured = Boolean(apiKey && from);
  const configuredAppUrl = process.env.PUBLIC_APP_URL;
  if (production && (!apiKey || !from || !configuredAppUrl)) {
    return res.status(503).json({ error: 'La récupération par e-mail n’est pas encore configurée.' });
  }

  try {
    const email = cleanText(req.body?.email, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(202).json({ message: !production && !emailConfigured ? passwordRecoveryDevelopmentNotice : passwordRecoveryAcknowledgement });
    }
    const user = await db.prepare('SELECT id,display_name FROM users WHERE lower(email)=? AND is_demo=0').get(email);
    if (!user) {
      return res.status(202).json({ message: !production && !emailConfigured ? passwordRecoveryDevelopmentNotice : passwordRecoveryAcknowledgement });
    }

    const origin = configuredAppUrl || req.get('Origin') || 'http://127.0.0.1:4175';
    const appUrl = new URL(origin);
    if (!allowedOrigins.has(appUrl.origin) || (production && appUrl.protocol !== 'https:')) {
      return res.status(503).json({ error: 'La récupération par e-mail n’est pas encore configurée.' });
    }

    const rawToken = randomBytes(32).toString('base64url');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const tokenHash = hashToken(rawToken);
    await db.prepare('DELETE FROM password_reset_tokens WHERE expires_at <= ? OR used_at IS NOT NULL').run(now);
    await db.prepare('DELETE FROM password_reset_tokens WHERE user_id=?').run(user.id);
    await db.prepare('INSERT INTO password_reset_tokens(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)')
      .run(randomUUID(), user.id, tokenHash, expiresAt, now);

    const resetUrl = new URL('/', appUrl.origin);
    resetUrl.searchParams.set('resetToken', rawToken);
    if (emailConfigured) {
      try {
        await sendPasswordResetEmail({
          apiKey,
          from,
          to: email,
          displayName: user.display_name,
          resetUrl: resetUrl.toString(),
        });
      } catch {
        await db.prepare('DELETE FROM password_reset_tokens WHERE token_hash=?').run(tokenHash);
        console.error('Password recovery email delivery failed.');
        return res.status(202).json({ message: passwordRecoveryAcknowledgement });
      }
    }

    res.status(202).json({
      message: !production && !emailConfigured ? passwordRecoveryDevelopmentNotice : passwordRecoveryAcknowledgement,
      ...(!production && !emailConfigured ? { resetUrl: resetUrl.toString() } : {}),
    });
  } catch (error) { next(error); }
});

app.post('/api/reset-password', passwordResetCompleteLimiter, async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (Array.from(password).length < 12 || password.length > 128) {
      return res.status(400).json({ error: 'Choisis un mot de passe de 12 à 128 caractères.' });
    }
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
      return res.status(400).json({ error: 'Ce lien est invalide ou a expiré. Demande un nouveau lien.' });
    }

    const tokenHash = hashToken(token);
    const now = new Date().toISOString();
    const reset = await db.prepare('SELECT user_id FROM password_reset_tokens WHERE token_hash=? AND expires_at>? AND used_at IS NULL').get(tokenHash, now);
    if (!reset) return res.status(400).json({ error: 'Ce lien est invalide ou a expiré. Demande un nouveau lien.' });

    const passwordHash = await hashPassword(password);
    const consumed = await db.prepare('UPDATE password_reset_tokens SET used_at=? WHERE token_hash=? AND expires_at>? AND used_at IS NULL')
      .run(now, tokenHash, now);
    const consumedCount = usePostgres ? consumed.rowCount : consumed.changes;
    if (consumedCount !== 1) return res.status(400).json({ error: 'Ce lien est invalide ou a expiré. Demande un nouveau lien.' });

    const updated = await db.prepare('UPDATE users SET password_hash=? WHERE id=? AND is_demo=0').run(passwordHash, reset.user_id);
    const updatedCount = usePostgres ? updated.rowCount : updated.changes;
    if (updatedCount !== 1) return res.status(400).json({ error: 'Ce lien est invalide ou a expiré. Demande un nouveau lien.' });
    await db.prepare('DELETE FROM sessions WHERE user_id=?').run(reset.user_id);
    await db.prepare('UPDATE password_reset_tokens SET used_at=? WHERE user_id=? AND used_at IS NULL').run(now, reset.user_id);
    res.json({ message: 'Ton mot de passe a été changé. Connecte-toi avec le nouveau.' });
  } catch (error) { next(error); }
});

app.post('/api/logout', async (req, res) => {
  if (req.tokenHash) (await db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.tokenHash));
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/account/type', requireAuth, async (req, res) => {
  const accountType = cleanText(req.body?.accountType, 16);
  if (!['buyer', 'seller'].includes(accountType)) {
    return res.status(400).json({ error: 'Choisis un compte utilisateur ou vendeur.' });
  }
  (await db.prepare('UPDATE users SET account_type = ? WHERE id = ?').run(accountType, req.user.id));
  const user = (await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id));
  res.json({ user: publicUser(user) });
});

app.post('/api/settings/privacy', requireAuth, async (req, res) => {
  const { discoverable, showCountry, messagePermission } = req.body || {};
  if (typeof discoverable !== 'boolean' || typeof showCountry !== 'boolean'
    || !['everyone', 'following', 'nobody'].includes(messagePermission)) {
    return res.status(400).json({ error: 'Vérifie les options de confidentialité.' });
  }
  (await db.prepare('UPDATE users SET discoverable=?,show_country=?,message_permission=? WHERE id=?')
    .run(Number(discoverable), Number(showCountry), messagePermission, req.user.id));
  const user = (await db.prepare('SELECT discoverable,show_country,message_permission FROM users WHERE id=?').get(req.user.id));
  res.json({ settings: privacySettings(user) });
});

app.post('/api/settings/theme', requireAuth, async (req, res) => {
  const theme = req.body?.theme;
  if (!['classic', 'blue'].includes(theme)) {
    return res.status(400).json({ error: 'Choisis un thème disponible.' });
  }
  await db.prepare('UPDATE users SET theme=? WHERE id=?').run(theme, req.user.id);
  res.json({ theme });
});

app.get('/api/products', async (req, res) => {
  const q = cleanText(req.query.q, 80).replace(/[\\%_]/g, '\\$&');
  const category = cleanText(req.query.category, 40);
  const country = cleanText(req.query.country, 80);
  const rows = (await db.prepare(`
    SELECT products.*, users.display_name AS seller_name
    FROM products JOIN users ON users.id = products.seller_id
    WHERE (? = '' OR products.category = ?)
      AND (? = '' OR products.country = ?)
      AND (? = '' OR products.title LIKE ? ESCAPE '\\' OR products.city LIKE ? ESCAPE '\\' OR products.country LIKE ? ESCAPE '\\' OR users.display_name LIKE ? ESCAPE '\\')
    ORDER BY products.created_at DESC LIMIT 100
  `).all(category, category, country, country, q, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`));
  res.json({ products: await Promise.all(rows.map((row) => productView(row, req.user?.id))) });
});

app.get('/api/search', async (req, res) => {
  const rawQuery = cleanText(req.query.q, 80);
  if (rawQuery.length < 2) return res.json({ users: [], products: [] });
  const q = rawQuery.replace(/[\\%_]/g, '\\$&');
  const pattern = `%${q}%`;
  const users = (await db.prepare(`
    SELECT id, display_name, CASE WHEN show_country=1 THEN country ELSE '' END AS country, account_type
    FROM users
    WHERE (discoverable=1 OR id=? OR EXISTS(SELECT 1 FROM follows WHERE follower_id=? AND followed_id=users.id))
      AND (display_name LIKE ? ESCAPE '\\' COLLATE NOCASE
       OR (show_country=1 AND country LIKE ? ESCAPE '\\' COLLATE NOCASE))
    ORDER BY CASE WHEN display_name LIKE ? ESCAPE '\\' COLLATE NOCASE THEN 0 ELSE 1 END, display_name
    LIMIT 6
  `).all(req.user?.id || '', req.user?.id || '', pattern, pattern, `${q}%`));
  const products = (await db.prepare(`
    SELECT products.*, users.display_name AS seller_name
    FROM products JOIN users ON users.id = products.seller_id
    WHERE products.title LIKE ? ESCAPE '\\' COLLATE NOCASE
       OR products.category LIKE ? ESCAPE '\\' COLLATE NOCASE
       OR products.description LIKE ? ESCAPE '\\' COLLATE NOCASE
       OR products.city LIKE ? ESCAPE '\\' COLLATE NOCASE
       OR products.country LIKE ? ESCAPE '\\' COLLATE NOCASE
       OR users.display_name LIKE ? ESCAPE '\\' COLLATE NOCASE
    ORDER BY products.created_at DESC
    LIMIT 6
  `).all(pattern, pattern, pattern, pattern, pattern, pattern));
  res.json({
    users: users.map((row) => ({ id: row.id, displayName: row.display_name, country: row.country, accountType: row.account_type })),
    products: await Promise.all(products.map((row) => productView(row, req.user?.id))),
  });
});

function saveImage(dataUrl) {
  if (!dataUrl) return '';
  if (typeof dataUrl !== 'string' || dataUrl.length > 2_850_000) throw new Error('Photo trop volumineuse.');
  const match = dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Error('Choisis une image JPG, PNG ou WebP.');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > 2_000_000) throw new Error('La photo doit peser au maximum 2 Mo.');
  const isJpeg = match[1] === 'jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8;
  const isPng = match[1] === 'png' && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const isWebp = match[1] === 'webp' && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) throw new Error('Le contenu du fichier ne correspond pas à une image prise en charge.');
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const name = `${randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(uploadDir, name), bytes, { flag: 'wx', mode: 0o640 });
  return `/uploads/${name}`;
}

function getMp4DurationSeconds(bytes) {
  if (bytes.length < 16 || bytes.toString('ascii', 4, 8) !== 'ftyp') return null;
  const boxEnd = (start, limit) => {
    if (start + 8 > limit) return null;
    let size = bytes.readUInt32BE(start);
    const type = bytes.toString('ascii', start + 4, start + 8);
    let header = 8;
    if (size === 1) {
      if (start + 16 > limit) return null;
      const largeSize = bytes.readBigUInt64BE(start + 8);
      if (largeSize > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      size = Number(largeSize);
      header = 16;
    } else if (size === 0) size = limit - start;
    if (size < header || start + size > limit) return null;
    return { type, start, size, header, end: start + size };
  };
  let offset = 0;
  while (offset < bytes.length) {
    const box = boxEnd(offset, bytes.length);
    if (!box) return null;
    if (box.type === 'moov') {
      let childOffset = box.start + box.header;
      while (childOffset < box.end) {
        const child = boxEnd(childOffset, box.end);
        if (!child) return null;
        if (child.type === 'mvhd') {
          const data = child.start + child.header;
          if (data + 20 > child.end) return null;
          const version = bytes[data];
          const timeScaleOffset = data + (version === 1 ? 20 : 12);
          const durationOffset = data + (version === 1 ? 24 : 16);
          if (timeScaleOffset + 4 > child.end || durationOffset + (version === 1 ? 8 : 4) > child.end) return null;
          const timeScale = bytes.readUInt32BE(timeScaleOffset);
          const duration = version === 1 ? Number(bytes.readBigUInt64BE(durationOffset)) : bytes.readUInt32BE(durationOffset);
          if (!timeScale || !Number.isFinite(duration)) return null;
          return duration / timeScale;
        }
        childOffset = child.end;
      }
      return null;
    }
    offset = box.end;
  }
  return null;
}

function saveVideo(dataUrl) {
  if (typeof dataUrl !== 'string' || dataUrl.length > 34_000_000) throw new Error('La vidéo dépasse la limite de 25 Mo.');
  const match = dataUrl.match(/^data:video\/mp4;base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Error('Choisis une vidéo MP4.');
  const bytes = Buffer.from(match[1], 'base64');
  if (!bytes.length || bytes.length > 25_000_000) throw new Error('La vidéo doit peser au maximum 25 Mo.');
  const duration = getMp4DurationSeconds(bytes);
  if (duration === null) throw new Error('Cette vidéo MP4 est invalide ou sa durée ne peut pas être vérifiée.');
  if (duration > 120) throw new Error('La vidéo doit durer au maximum 2 minutes.');
  const name = `${randomUUID()}.mp4`;
  fs.writeFileSync(path.join(uploadDir, name), bytes, { flag: 'wx', mode: 0o640 });
  return `/uploads/${name}`;
}

function removeLocalUpload(imageUrl) {
  if (typeof imageUrl !== 'string') return;
  const match = imageUrl.match(/^\/uploads\/([a-f0-9-]{36}\.(?:jpg|png|webp|mp4))$/i);
  if (!match) return;
  const filePath = path.resolve(uploadDir, match[1]);
  if (!filePath.startsWith(`${path.resolve(uploadDir)}${path.sep}`)) return;
  try { fs.unlinkSync(filePath); }
  catch (error) { if (error.code !== 'ENOENT') process.stderr.write(`Rinivo media cleanup failed: ${error.message}\n`); }
}

app.get('/api/feed', async (req, res) => {
  const rows = (await db.prepare(`SELECT p.id,p.user_id,p.caption,p.image_url,p.created_at,
      u.display_name AS author_name,CASE WHEN u.show_country=1 THEN u.country ELSE '' END AS author_country,
      (SELECT COUNT(*) FROM post_likes l WHERE l.post_id=p.id) AS like_count,
      EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id=p.id AND l.user_id=?) AS liked_by_me,
      (SELECT COUNT(*) FROM post_comments c WHERE c.post_id=p.id) AS comment_count
    FROM posts p JOIN users u ON u.id=p.user_id
    ORDER BY p.created_at DESC LIMIT 40`).all(req.user?.id || ''));
  res.json({ posts: rows.map((row) => ({
    id: row.id, userId: row.user_id, author: row.author_name, country: row.author_country,
    caption: row.caption, image: row.image_url, mediaType: /\.mp4(?:$|[?#])/i.test(row.image_url) ? 'video' : 'image', createdAt: row.created_at,
    likeCount: row.like_count, likedByMe: Boolean(row.liked_by_me), commentCount: row.comment_count,
  })) });
});

app.get('/api/stories', async (req, res) => {
  const rows = (await db.prepare(`SELECT s.id,s.user_id,s.caption,s.image_url,s.created_at,s.expires_at,
      u.display_name AS author_name,CASE WHEN u.show_country=1 THEN u.country ELSE '' END AS author_country
    FROM stories s JOIN users u ON u.id=s.user_id
    WHERE s.expires_at > ? ORDER BY s.created_at DESC LIMIT 50`).all(new Date().toISOString()));
  res.json({ stories: rows.map((row) => ({
    id: row.id, userId: row.user_id, author: row.author_name, country: row.author_country,
    caption: row.caption, image: row.image_url, createdAt: row.created_at, expiresAt: row.expires_at,
  })) });
});

app.post('/api/posts', requireAuth, async (req, res) => {
  const caption = cleanText(req.body?.caption, 2200);
  let imageUrl = '';
  if (req.body?.imageDataUrl && req.body?.videoDataUrl) return res.status(400).json({ error: 'Choisis une photo ou une vidéo pour ta publication.' });
  try { imageUrl = req.body?.videoDataUrl ? saveVideo(req.body.videoDataUrl) : saveImage(req.body?.imageDataUrl); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  if (!caption && !imageUrl) return res.status(400).json({ error: 'Ajoute un texte, une photo ou une vidéo à ta publication.' });
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  (await db.prepare('INSERT INTO posts(id,user_id,caption,image_url,created_at) VALUES(?,?,?,?,?)')
    .run(id, req.user.id, caption, imageUrl, createdAt));
  const author = (await db.prepare('SELECT display_name,CASE WHEN show_country=1 THEN country ELSE \'\' END AS country FROM users WHERE id=?').get(req.user.id));
  res.status(201).json({ post: {
    id, userId: req.user.id, author: author.display_name, country: author.country, caption,
    image: imageUrl, mediaType: req.body?.videoDataUrl ? 'video' : 'image', createdAt, likeCount: 0, likedByMe: false, commentCount: 0,
  } });
});

app.delete('/api/posts/:postId', requireAuth, async (req, res) => {
  const post = await db.prepare('SELECT id,user_id,image_url FROM posts WHERE id=?').get(req.params.postId);
  if (!post || post.user_id !== req.user.id) return res.status(404).json({ error: 'Publication introuvable.' });
  const deleted = await db.prepare('DELETE FROM posts WHERE id=? AND user_id=?').run(post.id, req.user.id);
  if (!deleted.changes) return res.status(404).json({ error: 'Publication introuvable.' });
  removeLocalUpload(post.image_url);
  res.json({ deleted: true });
});

app.delete('/api/stories/:storyId', requireAuth, async (req, res) => {
  const story = await db.prepare('SELECT id,user_id,image_url FROM stories WHERE id=?').get(req.params.storyId);
  if (!story || story.user_id !== req.user.id) return res.status(404).json({ error: 'Story introuvable.' });
  const deleted = await db.prepare('DELETE FROM stories WHERE id=? AND user_id=?').run(story.id, req.user.id);
  if (!deleted.changes) return res.status(404).json({ error: 'Story introuvable.' });
  removeLocalUpload(story.image_url);
  res.json({ deleted: true });
});

app.post('/api/posts/:postId/like', requireAuth, async (req, res) => {
  if (!(await db.prepare('SELECT 1 FROM posts WHERE id=?').get(req.params.postId))) return res.status(404).json({ error: 'Publication introuvable.' });
  (await db.prepare('INSERT OR IGNORE INTO post_likes(post_id,user_id,created_at) VALUES(?,?,?)')
    .run(req.params.postId, req.user.id, new Date().toISOString()));
  const likeCount = (await db.prepare('SELECT COUNT(*) AS n FROM post_likes WHERE post_id=?').get(req.params.postId)).n;
  res.json({ liked: true, likeCount });
});

app.delete('/api/posts/:postId/like', requireAuth, async (req, res) => {
  (await db.prepare('DELETE FROM post_likes WHERE post_id=? AND user_id=?').run(req.params.postId, req.user.id));
  const likeCount = (await db.prepare('SELECT COUNT(*) AS n FROM post_likes WHERE post_id=?').get(req.params.postId)).n;
  res.json({ liked: false, likeCount });
});

app.get('/api/posts/:postId/comments', async (req, res) => {
  const comments = (await db.prepare(`SELECT c.id,c.user_id,c.text,c.created_at,u.display_name AS author
    FROM post_comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=?
    ORDER BY c.created_at ASC LIMIT 100`).all(req.params.postId));
  res.json({ comments: comments.map((row) => ({ id: row.id, userId: row.user_id, text: row.text, author: row.author, createdAt: row.created_at })) });
});

app.post('/api/posts/:postId/comments', requireAuth, async (req, res) => {
  if (!(await db.prepare('SELECT 1 FROM posts WHERE id=?').get(req.params.postId))) return res.status(404).json({ error: 'Publication introuvable.' });
  const text = cleanText(req.body?.text, 500);
  if (!text) return res.status(400).json({ error: 'Écris un commentaire avant de publier.' });
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  (await db.prepare('INSERT INTO post_comments(id,post_id,user_id,text,created_at) VALUES(?,?,?,?,?)')
    .run(id, req.params.postId, req.user.id, text, createdAt));
  res.status(201).json({ comment: { id, userId: req.user.id, text, author: req.user.display_name, createdAt } });
});

app.post('/api/stories', requireAuth, async (req, res) => {
  const caption = cleanText(req.body?.caption, 180);
  let imageUrl = '';
  try { imageUrl = saveImage(req.body?.imageDataUrl); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  if (!imageUrl) return res.status(400).json({ error: 'Ajoute une photo à ta story.' });
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 86400000).toISOString();
  (await db.prepare('INSERT INTO stories(id,user_id,caption,image_url,created_at,expires_at) VALUES(?,?,?,?,?,?)')
    .run(id, req.user.id, caption, imageUrl, createdAt, expiresAt));
  res.status(201).json({ story: { id, userId: req.user.id, author: req.user.display_name, country: req.user.country, caption, image: imageUrl, createdAt, expiresAt } });
});

app.post('/api/products', requireAuth, async (req, res, next) => {
  try {
    if (req.user.account_type !== 'seller') return res.status(403).json({ error: 'Un compte vendeur est nécessaire pour publier un produit.' });
    const title = cleanText(req.body?.title, 80);
    const category = cleanText(req.body?.category, 40);
    const city = cleanText(req.body?.city, 80);
    const country = cleanText(req.body?.country, 80);
    const description = cleanText(req.body?.description, 1000);
    const currency = cleanText(req.body?.currency, 3).toUpperCase();
    const price = Number(req.body?.price);
    const allowedCurrencies = new Set(['USD','HTG','EUR','CAD','DOP']);
    if (!title || !category || !city || !country || !allowedCurrencies.has(currency) || !Number.isFinite(price) || price <= 0 || price > 1_000_000_000) {
      return res.status(400).json({ error: 'Vérifie le titre, le prix, la devise et le lieu de l’annonce.' });
    }
    let imageUrl = '';
    try { imageUrl = saveImage(req.body?.imageDataUrl); }
    catch (error) { return res.status(400).json({ error: error.message }); }
    const product = {
      id: randomUUID(), seller_id: req.user.id, title, category, price, currency,
      city, country, description, image_url: imageUrl, created_at: new Date().toISOString(), is_demo: 0,
    };
    (await db.prepare('INSERT INTO products(id,seller_id,title,category,price,currency,city,country,description,image_url,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(product.id, product.seller_id, title, category, price, currency, city, country, description, imageUrl, product.created_at));
    const row = (await db.prepare('SELECT products.*, users.display_name AS seller_name FROM products JOIN users ON users.id=products.seller_id WHERE products.id=?').get(product.id));
    res.status(201).json({ product: await productView(row, req.user.id) });
  } catch (error) { next(error); }
});

app.post('/api/orders', orderLimiter, async (req, res, next) => {
  try {
    const productId = cleanText(req.body?.productId, 80);
    const quantity = Number(req.body?.quantity);
    const buyerName = cleanText(req.body?.buyerName, 80);
    const buyerEmail = cleanText(req.body?.buyerEmail, 254).toLowerCase();
    const buyerPhone = cleanText(req.body?.buyerPhone, 30);
    const buyerCountry = cleanText(req.body?.buyerCountry, 80);
    const buyerCity = cleanText(req.body?.buyerCity, 80);
    const deliveryAddress = cleanText(req.body?.deliveryAddress, 300);
    const fulfillmentMethod = cleanText(req.body?.fulfillmentMethod, 16);
    const buyerNote = cleanText(req.body?.buyerNote, 500);
    const phoneDigits = buyerPhone.replace(/\D/g, '');
    if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 99
      || buyerName.length < 2 || phoneDigits.length < 7 || phoneDigits.length > 15
      || !buyerCountry || !buyerCity || !['pickup', 'delivery'].includes(fulfillmentMethod)
      || (buyerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail))
      || (fulfillmentMethod === 'delivery' && !deliveryAddress)) {
      return res.status(400).json({ error: 'Vérifie les coordonnées, la quantité et le mode de remise.' });
    }
    const product = (await db.prepare(`SELECT products.*, users.display_name AS seller_name, users.is_demo AS seller_is_demo
      FROM products JOIN users ON users.id = products.seller_id WHERE products.id = ?`).get(productId));
    if (!product || Boolean(Number(product.is_demo)) || Boolean(Number(product.seller_is_demo))) {
      return res.status(404).json({ error: 'Ce produit ne peut pas recevoir de commande.' });
    }
    if (req.user?.id && req.user.id === product.seller_id) {
      return res.status(400).json({ error: 'Tu ne peux pas commander ton propre produit.' });
    }
    const unitPrice = Number(product.price);
    const subtotal = Math.round((unitPrice * quantity + Number.EPSILON) * 100) / 100;
    const id = randomUUID();
    const now = new Date().toISOString();
    const orderCode = `RNV-${now.slice(0, 10).replace(/-/g, '')}-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    const values = [
      id, orderCode, product.id, product.seller_id, req.user?.id || null,
      product.seller_name, product.title, product.category, unitPrice, product.currency,
      quantity, subtotal, buyerName, buyerEmail, buyerPhone, buyerCountry, buyerCity,
      fulfillmentMethod === 'delivery' ? deliveryAddress : '', fulfillmentMethod, buyerNote,
      'pending', now, now, '', '', 'not_connected',
    ];
    await db.prepare(`INSERT INTO orders (
      id,order_code,product_id,seller_id,buyer_id,seller_name,product_title,product_category,
      unit_price,currency,quantity,subtotal,buyer_name,buyer_email,buyer_phone,buyer_country,
      buyer_city,delivery_address,fulfillment_method,buyer_note,status,created_at,updated_at,
      external_platform,external_order_id,integration_status
    ) VALUES (${values.map(() => '?').join(',')})`).run(...values);
    const row = (await db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
    res.status(201).json({ order: orderView(row) });
  } catch (error) { next(error); }
});

app.get('/api/orders', requireAuth, async (req, res) => {
  const rows = (await db.prepare(`SELECT * FROM orders
    WHERE buyer_id = ? OR seller_id = ? ORDER BY created_at DESC LIMIT 200`).all(req.user.id, req.user.id));
  res.json({ orders: rows.map(orderView) });
});

app.post('/api/orders/:orderId/status', requireAuth, async (req, res) => {
  const nextStatus = cleanText(req.body?.status, 20);
  const order = (await db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.orderId));
  if (!order) return res.status(404).json({ error: 'Commande introuvable.' });
  const sellerTransitions = {
    pending: ['confirmed', 'rejected'],
    confirmed: ['preparing', 'rejected'],
    preparing: ['ready', 'rejected'],
    ready: ['completed'],
  };
  const isSeller = order.seller_id === req.user.id;
  const isBuyer = order.buyer_id === req.user.id;
  const canCancel = isBuyer && order.status === 'pending' && nextStatus === 'cancelled';
  const canUpdate = isSeller && (sellerTransitions[order.status] || []).includes(nextStatus);
  if (!canCancel && !canUpdate) return res.status(403).json({ error: 'Cette commande ne peut pas être modifiée par ce compte.' });
  const updatedAt = new Date().toISOString();
  await db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, updatedAt, order.id);
  res.json({ order: { id: order.id, orderCode: order.order_code, status: nextStatus, updatedAt } });
});

app.get('/api/follows', requireAuth, async (req, res) => {
  const rows = (await db.prepare(`SELECT users.id,users.display_name,users.country,COUNT(products.id) AS product_count
    FROM follows JOIN users ON users.id=follows.followed_id LEFT JOIN products ON products.seller_id=users.id
    WHERE follows.follower_id=? GROUP BY users.id ORDER BY users.display_name`).all(req.user.id));
  res.json({ sellers: rows.map((row) => ({ id: row.id, displayName: row.display_name, country: row.country, productCount: row.product_count })) });
});

app.get('/api/favorites', requireAuth, async (req, res) => {
  const rows = await db.prepare('SELECT product_id FROM product_favorites WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
  res.json({ favorites: rows.map((row) => row.product_id) });
});

app.put('/api/favorites', requireAuth, async (req, res) => {
  const submittedIds = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
  const productIds = [...new Set(submittedIds.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 128))].slice(0, 300);
  for (const productId of productIds) {
    const exists = await db.prepare('SELECT 1 FROM products WHERE id = ?').get(productId);
    if (!exists) continue;
    await db.prepare('INSERT INTO product_favorites(user_id,product_id,created_at) VALUES(?,?,?) ON CONFLICT(user_id,product_id) DO NOTHING')
      .run(req.user.id, productId, new Date().toISOString());
  }
  const rows = await db.prepare('SELECT product_id FROM product_favorites WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
  res.json({ favorites: rows.map((row) => row.product_id) });
});

app.post('/api/favorites/:productId', requireAuth, async (req, res) => {
  const product = await db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.productId);
  if (!product) return res.status(404).json({ error: 'Produit introuvable.' });
  await db.prepare('INSERT INTO product_favorites(user_id,product_id,created_at) VALUES(?,?,?) ON CONFLICT(user_id,product_id) DO NOTHING')
    .run(req.user.id, product.id, new Date().toISOString());
  res.json({ favorite: true });
});

app.delete('/api/favorites/:productId', requireAuth, async (req, res) => {
  await db.prepare('DELETE FROM product_favorites WHERE user_id = ? AND product_id = ?').run(req.user.id, req.params.productId);
  res.json({ favorite: false });
});

app.post('/api/follows/:userId', requireAuth, async (req, res) => {
  const target = (await db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.userId));
  if (!target || target.id === req.user.id) return res.status(400).json({ error: 'Cette boutique ne peut pas être suivie.' });
  (await db.prepare('INSERT OR IGNORE INTO follows(follower_id,followed_id,created_at) VALUES(?,?,?)')
    .run(req.user.id, target.id, new Date().toISOString()));
  res.json({ following: true });
});

app.delete('/api/follows/:userId', requireAuth, async (req, res) => {
  (await db.prepare('DELETE FROM follows WHERE follower_id = ? AND followed_id = ?').run(req.user.id, req.params.userId));
  res.json({ following: false });
});

app.get('/api/users/:userId', async (req, res) => {
  const user = (await db.prepare(`SELECT users.id,users.display_name,
    CASE WHEN users.show_country=1 THEN users.country ELSE '' END AS country,
    users.created_at,users.is_demo,
    (SELECT COUNT(*) FROM follows WHERE followed_id=users.id) AS follower_count,
    (SELECT COUNT(*) FROM products WHERE seller_id=users.id) AS product_count,
    EXISTS(SELECT 1 FROM follows WHERE follower_id=? AND followed_id=users.id) AS is_following
    FROM users WHERE users.id=?`).get(req.user?.id || '', req.params.userId));
  if (!user) return res.status(404).json({ error: 'Boutique introuvable.' });
  res.json({ seller: { ...publicUser(user), followerCount: user.follower_count, productCount: user.product_count, isFollowing: Boolean(user.is_following) } });
});

app.post('/api/conversations', requireAuth, async (req, res) => {
  const otherId = cleanText(req.body?.userId, 80);
  if (!otherId || otherId === req.user.id) return res.status(400).json({ error: 'Choisis un autre utilisateur.' });
  const recipient = (await db.prepare('SELECT id,message_permission FROM users WHERE id = ?').get(otherId));
  if (!recipient) return res.status(404).json({ error: 'Utilisateur introuvable.' });
  const [a, b] = [req.user.id, otherId].sort();
  const existing = (await db.prepare('SELECT id FROM conversations WHERE participant_a=? AND participant_b=?').get(a, b));
  if (!existing && recipient.message_permission === 'nobody') {
    return res.status(403).json({ error: 'Cette personne n’accepte pas les nouveaux messages pour le moment.' });
  }
  if (!existing && recipient.message_permission === 'following'
    && !(await db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND followed_id=?').get(otherId, req.user.id))) {
    return res.status(403).json({ error: 'Cette personne accepte les messages des comptes qu’elle suit uniquement.' });
  }
  (await db.prepare('INSERT OR IGNORE INTO conversations(id,participant_a,participant_b,created_at) VALUES(?,?,?,?)')
    .run(randomUUID(), a, b, new Date().toISOString()));
  const conversation = (await db.prepare('SELECT id FROM conversations WHERE participant_a=? AND participant_b=?').get(a, b));
  res.status(201).json({ conversationId: conversation.id });
});

app.get('/api/conversations', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const rows = (await db.prepare(`SELECT c.id,c.created_at,
    CASE WHEN c.participant_a=? THEN b.id ELSE a.id END AS other_id,
    CASE WHEN c.participant_a=? THEN b.display_name ELSE a.display_name END AS other_name,
    CASE WHEN c.participant_a=? THEN b.last_seen_at ELSE a.last_seen_at END AS other_last_seen,
    (SELECT m.id FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS latest_id,
    (SELECT m.ciphertext FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS latest_ciphertext,
    (SELECT m.iv FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS latest_iv,
    (SELECT m.auth_tag FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS latest_tag,
    (SELECT m.created_at FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS latest_at
    FROM conversations c JOIN users a ON a.id=c.participant_a JOIN users b ON b.id=c.participant_b
    WHERE c.participant_a=? OR c.participant_b=?
    ORDER BY COALESCE(
      (SELECT m.created_at FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1),
      c.created_at
    ) DESC`).all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id));
  const conversations = rows.map((row) => ({
    id: row.id,
    otherUser: { id: row.other_id, displayName: row.other_name, lastSeenAt: row.other_last_seen || null },
    latestMessage: row.latest_id ? decryptMessage({ ciphertext: row.latest_ciphertext, iv: row.latest_iv, auth_tag: row.latest_tag }) : '',
    updatedAt: row.latest_at || row.created_at,
  }));
  res.json({ conversations });
});

async function participantConversation(conversationId, userId) {
  return (await db.prepare('SELECT id FROM conversations WHERE id=? AND (participant_a=? OR participant_b=?)')
    .get(conversationId, userId, userId));
}

app.get('/api/conversations/:conversationId/messages', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const conversation = await participantConversation(req.params.conversationId, req.user.id);
  if (!conversation) return res.status(404).json({ error: 'Conversation introuvable.' });
  const messages = (await db.prepare(`SELECT id,sender_id,ciphertext,iv,auth_tag,created_at FROM messages
    WHERE conversation_id=? ORDER BY created_at ASC LIMIT 300`).all(conversation.id)).map((message) => ({
      id: message.id,
      senderId: message.sender_id,
      text: decryptMessage(message),
      createdAt: message.created_at,
    }));
  res.json({ messages });
});

app.delete('/api/conversations/:conversationId/messages/:messageId', requireAuth, async (req, res) => {
  const conversation = await participantConversation(req.params.conversationId, req.user.id);
  if (!conversation) return res.status(404).json({ error: 'Message introuvable.' });
  const result = await db.prepare('DELETE FROM messages WHERE id=? AND conversation_id=? AND sender_id=?')
    .run(req.params.messageId, conversation.id, req.user.id);
  if (!result.changes) return res.status(404).json({ error: 'Message introuvable.' });
  res.json({ deleted: true });
});

app.post('/api/conversations/:conversationId/messages', requireAuth, async (req, res) => {
  const conversation = await participantConversation(req.params.conversationId, req.user.id);
  if (!conversation) return res.status(404).json({ error: 'Conversation introuvable.' });
  const text = cleanText(req.body?.text, 2000);
  if (!text) return res.status(400).json({ error: 'Le message ne peut pas être vide.' });
  const encrypted = encryptMessage(text);
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  (await db.prepare('INSERT INTO messages(id,conversation_id,sender_id,ciphertext,iv,auth_tag,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, conversation.id, req.user.id, encrypted.ciphertext, encrypted.iv, encrypted.authTag, createdAt));
  res.status(201).json({ message: { id, senderId: req.user.id, text, createdAt } });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Route introuvable.' }));

if (production) {
  const distDir = path.join(root, 'dist');
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.get(/.*/, (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((error, _req, res, _next) => {
  if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'La photo est trop volumineuse.' });
  process.stderr.write(`Rinivo request failed: ${error?.message || 'unknown error'}\n`);
  res.status(500).json({ error: 'Une erreur est survenue. Réessaie.' });
});

const server = app.listen(port, host, () => {
  process.stdout.write(`Rinivo API ready at http://${host}:${port}\n`);
});

function shutdown() {
  server.close(() => {
    Promise.resolve(db.close()).finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
