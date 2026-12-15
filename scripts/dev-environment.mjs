const DATABASE_CREDENTIAL_ENV = [
  'DATABASE_URL',
  'RINIVO_RUNTIME_DATABASE_URL',
  'RINIVO_RUNTIME_DATABASE_URL_FILE',
  'RINIVO_SUPABASE_PROJECT_REF',
  'MARKETHUB_RUNTIME_DATABASE_URL',
  'MARKETHUB_RUNTIME_DATABASE_URL_FILE',
];

export function createLocalDevelopmentEnvironment(source = process.env) {
  const env = { ...source, NODE_ENV: 'development' };
  for (const name of DATABASE_CREDENTIAL_ENV) env[name] = '';
  return env;
}
