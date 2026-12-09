import { readFileSync } from 'node:fs';

export const FILE_BACKED_SECRETS = [
  'RINIVO_RUNTIME_DATABASE_URL',
  'MESSAGE_ENCRYPTION_KEY',
  'RESEND_API_KEY',
];

export function loadSecretFiles(env = process.env) {
  if (!env.RINIVO_RUNTIME_DATABASE_URL && env.MARKETHUB_RUNTIME_DATABASE_URL) env.RINIVO_RUNTIME_DATABASE_URL = env.MARKETHUB_RUNTIME_DATABASE_URL;
  if (!env.RINIVO_RUNTIME_DATABASE_URL_FILE && env.MARKETHUB_RUNTIME_DATABASE_URL_FILE) env.RINIVO_RUNTIME_DATABASE_URL_FILE = env.MARKETHUB_RUNTIME_DATABASE_URL_FILE;
  for (const name of FILE_BACKED_SECRETS) {
    const filePath = env[`${name}_FILE`];
    if (!filePath) continue;

    let value;
    try {
      value = readFileSync(filePath, 'utf8').replace(/\r?\n$/, '');
    } catch {
      throw new Error(`${name}_FILE could not be read.`);
    }
    if (!value) throw new Error(`${name}_FILE is empty.`);
    if (env[name] && env[name] !== value) {
      throw new Error(`Conflicting values are configured for ${name} and ${name}_FILE.`);
    }
    env[name] = value;
  }
  return env;
}
