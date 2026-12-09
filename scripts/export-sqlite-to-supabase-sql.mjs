import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const legacySourcePath = path.join(root, 'data', 'markethub.sqlite');
const sourcePath = path.resolve(process.env.DATABASE_PATH || (fs.existsSync(legacySourcePath) ? legacySourcePath : path.join(root, 'data', 'rinivo.sqlite')));
const tables = [
  { name: 'users', columns: ['id', 'email', 'display_name', 'password_hash', 'country', 'account_type', 'discoverable', 'show_country', 'message_permission', 'created_at', 'is_demo'] },
  { name: 'products', columns: ['id', 'seller_id', 'title', 'category', 'price', 'currency', 'city', 'country', 'description', 'image_url', 'created_at', 'is_demo'] },
  { name: 'posts', columns: ['id', 'user_id', 'caption', 'image_url', 'created_at'] },
  { name: 'conversations', columns: ['id', 'participant_a', 'participant_b', 'created_at'] },
  { name: 'stories', columns: ['id', 'user_id', 'caption', 'image_url', 'created_at', 'expires_at', 'is_demo'] },
  { name: 'follows', columns: ['follower_id', 'followed_id', 'created_at'] },
  { name: 'messages', columns: ['id', 'conversation_id', 'sender_id', 'ciphertext', 'iv', 'auth_tag', 'created_at'] },
  { name: 'post_likes', columns: ['post_id', 'user_id', 'created_at'] },
  { name: 'post_comments', columns: ['id', 'post_id', 'user_id', 'text', 'created_at'] },
];

if (!fs.existsSync(sourcePath)) throw new Error(`Base SQLite introuvable : ${sourcePath}`);
const source = new DatabaseSync(sourcePath, { readOnly: true });
const literal = (value) => {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Valeur numérique invalide dans la base source.');
    return String(value);
  }
  if (typeof value === 'bigint') return String(value);
  return `'${String(value).replaceAll("'", "''")}'`;
};

try {
  const rowsByTable = new Map();
  for (const table of tables) {
    const columns = table.columns.map((column) => `"${column}"`).join(', ');
    rowsByTable.set(table.name, source.prepare(`SELECT ${columns} FROM "${table.name}"`).all());
  }

  const targetTables = [...tables.map((table) => table.name), 'sessions'];
  const emptyChecks = targetTables.map((name) => `(SELECT count(*) FROM public."${name}") <> 0`).join('\n      OR ');
  const statements = [
    '-- Import généré depuis la base SQLite Rinivo; garde ce contenu privé.',
    '-- Destination: exécuter uniquement dans le projet Supabase Rinivo correct.',
    '-- Les sessions ne sont pas copiées: les utilisateurs devront se reconnecter.',
    'BEGIN;',
    `DO $rinivo_guard$\nBEGIN\n  IF ${emptyChecks} THEN\n    RAISE EXCEPTION 'Import annulé: au moins une table cible contient déjà des lignes.';\n  END IF;\nEND\n$rinivo_guard$;`,
  ];

  for (const table of tables) {
    const rows = rowsByTable.get(table.name);
    if (!rows.length) continue;
    const columns = table.columns.map((column) => `"${column}"`).join(', ');
    const tuples = rows.map((row) => `(${table.columns.map((column) => literal(row[column])).join(', ')})`);
    statements.push(`INSERT INTO public."${table.name}" (${columns}) VALUES\n${tuples.join(',\n')};`);
  }

  statements.push('COMMIT;');
  process.stdout.write(`${statements.join('\n\n')}\n`);
} finally {
  source.close();
}
