import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const supabaseCa = fs.readFileSync(path.join(root, 'certs', 'supabase-prod-ca-2021.crt'), 'utf8');
const legacySourcePath = path.join(root, 'data', 'markethub.sqlite');
const sourcePath = path.resolve(process.env.DATABASE_PATH || (fs.existsSync(legacySourcePath) ? legacySourcePath : path.join(root, 'data', 'rinivo.sqlite')));
const apply = process.argv.includes('--apply');
const excludeDemo = process.argv.includes('--exclude-demo');

const tables = [
  { name: 'users', columns: ['id', 'email', 'display_name', 'password_hash', 'country', 'account_type', 'discoverable', 'show_country', 'message_permission', 'created_at', 'is_demo'], excludeDemoWhere: 'WHERE is_demo = 0' },
  { name: 'products', columns: ['id', 'seller_id', 'title', 'category', 'price', 'currency', 'city', 'country', 'description', 'image_url', 'created_at', 'is_demo'], excludeDemoWhere: 'WHERE is_demo = 0 AND seller_id IN (SELECT id FROM users WHERE is_demo = 0)' },
  { name: 'posts', columns: ['id', 'user_id', 'caption', 'image_url', 'created_at'], excludeDemoWhere: 'WHERE user_id IN (SELECT id FROM users WHERE is_demo = 0)' },
  { name: 'conversations', columns: ['id', 'participant_a', 'participant_b', 'created_at'], excludeDemoWhere: 'WHERE participant_a IN (SELECT id FROM users WHERE is_demo = 0) AND participant_b IN (SELECT id FROM users WHERE is_demo = 0)' },
  { name: 'stories', columns: ['id', 'user_id', 'caption', 'image_url', 'created_at', 'expires_at', 'is_demo'], excludeDemoWhere: 'WHERE is_demo = 0 AND user_id IN (SELECT id FROM users WHERE is_demo = 0)' },
  { name: 'follows', columns: ['follower_id', 'followed_id', 'created_at'], excludeDemoWhere: 'WHERE follower_id IN (SELECT id FROM users WHERE is_demo = 0) AND followed_id IN (SELECT id FROM users WHERE is_demo = 0)' },
  { name: 'messages', columns: ['id', 'conversation_id', 'sender_id', 'ciphertext', 'iv', 'auth_tag', 'created_at'], excludeDemoWhere: 'WHERE sender_id IN (SELECT id FROM users WHERE is_demo = 0) AND conversation_id IN (SELECT id FROM conversations WHERE participant_a IN (SELECT id FROM users WHERE is_demo = 0) AND participant_b IN (SELECT id FROM users WHERE is_demo = 0))' },
  { name: 'post_likes', columns: ['post_id', 'user_id', 'created_at'], excludeDemoWhere: 'WHERE user_id IN (SELECT id FROM users WHERE is_demo = 0) AND post_id IN (SELECT id FROM posts WHERE user_id IN (SELECT id FROM users WHERE is_demo = 0))' },
  { name: 'post_comments', columns: ['id', 'post_id', 'user_id', 'text', 'created_at'], excludeDemoWhere: 'WHERE user_id IN (SELECT id FROM users WHERE is_demo = 0) AND post_id IN (SELECT id FROM posts WHERE user_id IN (SELECT id FROM users WHERE is_demo = 0))' },
];

const quoteIdentifier = (name) => `"${name.replaceAll('"', '""')}"`;
const whereFor = (table) => (excludeDemo ? table.excludeDemoWhere : '');
const source = new DatabaseSync(sourcePath, { readOnly: true });
const counts = new Map();

try {
  if (!fs.existsSync(sourcePath)) throw new Error(`SQLite introuvable : ${sourcePath}`);

  for (const table of tables) {
    const localColumns = new Set(source.prepare(`PRAGMA table_info(${quoteIdentifier(table.name)})`).all().map((column) => column.name));
    const missing = table.columns.filter((column) => !localColumns.has(column));
    if (missing.length) throw new Error(`Schéma SQLite inattendu pour ${table.name}; colonnes absentes: ${missing.join(', ')}`);

    const row = source.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table.name)} ${whereFor(table)}`).get();
    counts.set(table.name, Number(row.count));
  }

  console.log(`Base SQLite source : ${sourcePath}`);
  console.log(`Mode : ${excludeDemo ? 'sans comptes et contenus de démonstration' : 'toutes les lignes, y compris la démonstration'}`);
  for (const table of tables) {
    if (['users', 'products', 'stories'].includes(table.name)) {
      const demoCount = Number(source.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table.name)} WHERE is_demo = 1`).get().count);
      console.log(`${table.name}: ${counts.get(table.name)} ligne(s) à importer${excludeDemo ? ` (${demoCount} de démonstration exclue(s))` : `, dont ${demoCount} de démonstration`}`);
    } else {
      console.log(`${table.name}: ${counts.get(table.name)} ligne(s)`);
    }
  }
  console.log('sessions: non transférées (les utilisateurs devront se reconnecter)');

  if (!apply) {
    console.log('\nAperçu seulement : aucune écriture dans Supabase. Relance avec --apply après vérification des comptes et des contenus à conserver.');
  } else {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL doit être configurée localement avant l’import.');

    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { ca: supabaseCa, rejectUnauthorized: true },
      max: 1,
      connectionTimeoutMillis: 10000,
    });
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      await client.query(`LOCK TABLE ${tables.map((table) => `public.${quoteIdentifier(table.name)}`).join(', ')} IN SHARE ROW EXCLUSIVE MODE`);

      for (const table of tables) {
        const schema = await client.query(
          'SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2',
          ['public', table.name],
        );
        const remoteColumns = new Set(schema.rows.map((column) => column.column_name));
        const missing = table.columns.filter((column) => !remoteColumns.has(column));
        if (missing.length) throw new Error(`Schéma Supabase inattendu pour ${table.name}; colonnes absentes: ${missing.join(', ')}`);

        const targetCount = await client.query(`SELECT COUNT(*)::bigint AS count FROM public.${quoteIdentifier(table.name)}`);
        if (Number(targetCount.rows[0].count) !== 0) {
          throw new Error(`La table Supabase ${table.name} n'est pas vide. Import annulé pour éviter les doublons.`);
        }
      }

      const batchSize = 500;
      for (const table of tables) {
        const columnSql = table.columns.map(quoteIdentifier).join(', ');
        const selectSql = `SELECT ${columnSql} FROM ${quoteIdentifier(table.name)} ${whereFor(table)}`;
        const iterator = source.prepare(selectSql).iterate();
        let batch = [];
        let imported = 0;

        const writeBatch = async () => {
          if (!batch.length) return;
          const values = [];
          const tuples = batch.map((row) => {
            const start = values.length;
            values.push(...table.columns.map((column) => row[column]));
            return `(${table.columns.map((_, index) => `$${start + index + 1}`).join(', ')})`;
          });
          await client.query(`INSERT INTO public.${quoteIdentifier(table.name)} (${columnSql}) VALUES ${tuples.join(', ')}`, values);
          imported += batch.length;
          batch = [];
        };

        for (const row of iterator) {
          batch.push(row);
          if (batch.length >= batchSize) await writeBatch();
        }
        await writeBatch();
        if (imported !== counts.get(table.name)) throw new Error(`Le nombre importé pour ${table.name} ne correspond pas au nombre source.`);
        console.log(`${table.name}: ${imported} ligne(s) transférée(s)`);
      }

      await client.query('COMMIT');
      console.log('\nImport terminé. Les sessions ont été ignorées; reconnecte les comptes dans Rinivo.');
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client?.release();
      await pool.end();
    }
  }
} finally {
  source.close();
}
