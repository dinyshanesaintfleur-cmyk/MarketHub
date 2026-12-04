import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(projectRoot, '.env');
const caPath = path.join(projectRoot, 'certs', 'supabase-prod-ca-2021.crt');
const host = '127.0.0.1';
const port = 4176;
const databaseHost = 'aws-1-us-west-2.pooler.supabase.com';
const databaseUser = 'postgres.rmmpadzgkuizshobvshl';
const nonce = randomBytes(32).toString('base64url');
const allowedOrigin = `http://${host}:${port}`;
let attempts = 0;

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function page(message = '', isError = false) {
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connexion Markethub à Supabase</title>
<style>
body{font:16px system-ui,sans-serif;max-width:600px;margin:48px auto;padding:0 20px;color:#17221d;background:#f4f8f5}main{background:white;border:1px solid #d8e3dc;border-radius:18px;padding:28px;box-shadow:0 12px 36px #16382212}h1{font-size:25px;margin:0 0 12px}p{line-height:1.5;color:#46564d}label{display:block;font-weight:650;margin:24px 0 8px}input{box-sizing:border-box;width:100%;padding:13px;border:1px solid #9aaba0;border-radius:10px;font-size:17px}button{margin-top:16px;background:#087a49;color:#fff;border:0;border-radius:10px;padding:13px 18px;font-weight:700;font-size:16px;cursor:pointer}button:disabled{opacity:.6}.note{font-size:14px;background:#eef6f0;padding:12px;border-radius:10px}.message{margin-top:18px;color:${isError ? '#a2322b' : '#087a49'};font-weight:650}
</style><main><h1>Connecter Markethub à sa base Supabase</h1>
<p>Cette page locale teste le mot de passe PostgreSQL et l’enregistre dans le fichier privé <code>.env</code> uniquement si la connexion sécurisée réussit.</p>
<p class="note">La page écoute seulement sur cet ordinateur (127.0.0.1). Le mot de passe n’est pas transmis à un site externe, n’apparaît pas dans l’adresse et n’est jamais affiché.</p>
${message ? `<p class="message" role="status">${escapeHtml(message)}</p>` : ''}
<form method="post" action="/configure" autocomplete="off"><input type="hidden" name="nonce" value="${nonce}">
<label for="password">Mot de passe PostgreSQL défini dans Supabase</label><input id="password" name="password" type="password" required minlength="1" maxlength="1024" autocomplete="new-password">
<button type="submit">Tester et enregistrer</button></form></main></html>`;
}

function respond(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'Pragma': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  });
  response.end(body);
}

const server = createServer(async (request, response) => {
  if (request.headers.host !== `${host}:${port}`) return respond(response, 403, page('Adresse locale invalide.', true));
  if (request.method === 'GET' && request.url === '/') return respond(response, 200, page());
  if (request.method !== 'POST' || request.url !== '/configure') return respond(response, 404, page('Page introuvable.', true));
  if (request.headers.origin !== allowedOrigin) return respond(response, 403, page('Origine refusée.', true));
  if (!String(request.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded')) {
    return respond(response, 415, page('Format de requête refusé.', true));
  }

  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 8192) {
      request.destroy();
      return;
    }
  }

  const form = new URLSearchParams(body);
  const suppliedNonce = form.get('nonce') || '';
  const nonceOk = suppliedNonce.length === nonce.length && timingSafeEqual(Buffer.from(suppliedNonce), Buffer.from(nonce));
  let password = form.get('password') || '';
  body = '';
  form.delete('password');
  if (!nonceOk || !password || password.length > 1024) {
    password = '';
    return respond(response, 400, page('Saisie refusée. Recharge cette page et réessaie.', true));
  }
  attempts += 1;

  let pool;
  try {
    if (!/^DATABASE_URL=/m.test(readFileSync(envPath, 'utf8'))) throw new Error('ENV_LINE_MISSING');
    const ca = readFileSync(caPath, 'utf8');
    const encodedPassword = encodeURIComponent(password).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
    const connectionString = `postgresql://${databaseUser}:${encodedPassword}@${databaseHost}:5432/postgres`;
    password = '';
    pool = new Pool({ connectionString, ssl: { ca, rejectUnauthorized: true }, max: 1, connectionTimeoutMillis: 10000 });
    await pool.query('SELECT 1');

    const existingEnv = readFileSync(envPath, 'utf8');
    const updatedEnv = existingEnv.replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${connectionString}`);
    writeFileSync(envPath, updatedEnv, { encoding: 'utf8' });
    respond(response, 200, page('Connexion vérifiée. DATABASE_URL a été enregistrée dans .env; aucun mot de passe n’est affiché.'));
    setTimeout(() => server.close(), 300);
  } catch (error) {
    password = '';
    const code = error.code || (error.message === 'ENV_LINE_MISSING' ? 'ENV_LINE_MISSING' : error.name || 'CONNECTION_FAILED');
    const guidance = code === '28P01'
      ? 'Le serveur a refusé ce mot de passe (28P01). Vérifie que la réinitialisation Supabase a bien été envoyée et réessaie avec le mot de passe défini.'
      : `La connexion a échoué (${code}). Aucun mot de passe n’a été enregistré.`;
    respond(response, 200, page(guidance, true));
    if (attempts >= 3) setTimeout(() => server.close(), 300);
  } finally {
    if (pool) await pool.end().catch(() => {});
  }
});

server.listen(port, host, () => {});
