import { assertSupabaseProjectRef } from './supabase-project-ref.js';

function parsePublicHttpsOrigin(value, name) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid HTTPS origin.`);
  }
  if (url.protocol !== 'https:' || url.origin !== value) {
    throw new Error(`${name} must be an HTTPS origin without a path, query, or fragment.`);
  }
  return url.origin;
}

export function assertProductionConfig(env, databaseUrl, port = Number(env.PORT || 4174)) {
  if (!env.RINIVO_RUNTIME_DATABASE_URL) {
    throw new Error('RINIVO_RUNTIME_DATABASE_URL must be configured in production; refusing to use a general admin database credential.');
  }
  if (databaseUrl !== env.RINIVO_RUNTIME_DATABASE_URL) {
    throw new Error('Production database connection must use RINIVO_RUNTIME_DATABASE_URL.');
  }
  const projectRef = String(env.RINIVO_SUPABASE_PROJECT_REF || '').trim().toLowerCase();
  if (!/^[a-z0-9]{20}$/.test(projectRef)) {
    throw new Error('RINIVO_SUPABASE_PROJECT_REF must be a 20-character Supabase project reference.');
  }
  assertSupabaseProjectRef(databaseUrl, projectRef);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }
  if (env.HOST && env.HOST !== '0.0.0.0') {
    throw new Error('HOST must be 0.0.0.0 for the public production service.');
  }
  if (env.TRUST_PROXY !== '1') {
    throw new Error('TRUST_PROXY=1 is required behind the production HTTPS proxy.');
  }

  const origins = (env.APP_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!origins.length) throw new Error('Set APP_ORIGINS to the allowed origins in production.');
  for (const origin of origins) {
    if (origin !== 'capacitor://localhost') parsePublicHttpsOrigin(origin, 'APP_ORIGINS entry');
  }
  for (const nativeOrigin of ['capacitor://localhost', 'https://localhost']) {
    if (!origins.includes(nativeOrigin)) {
      throw new Error(`APP_ORIGINS must include ${nativeOrigin} for the Android and iOS apps.`);
    }
  }

  if (!env.PUBLIC_APP_URL) throw new Error('PUBLIC_APP_URL must point to the public HTTPS website in production.');
  const publicOrigin = parsePublicHttpsOrigin(env.PUBLIC_APP_URL, 'PUBLIC_APP_URL');

  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL) {
    throw new Error('RESEND_API_KEY and RESEND_FROM_EMAIL are required for production password recovery.');
  }

  return { projectRef, origins, publicOrigin };
}
