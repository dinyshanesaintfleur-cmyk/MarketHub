import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { encryptStreamToBackup, verifyEncryptedBackup, decryptBackupToStream } from './encrypted-backup.js';

const projectRef = 'abcdefghijklmnopqrst';
const key = Buffer.alloc(32, 11);
const source = Buffer.from('synthetic Rinivo backup fixture\0\n', 'utf8');
const tempDir = await mkdtemp(path.join(os.tmpdir(), 'rinivo-backup-qa-'));
const backupPath = path.join(tempDir, 'fixture.mhbackup');
const corruptPath = path.join(tempDir, 'corrupt.mhbackup');
const restoredChunks = [];
const output = new Writable({ write(chunk, _encoding, callback) { restoredChunks.push(Buffer.from(chunk)); callback(); } });

try {
  await encryptStreamToBackup(Readable.from([source]), backupPath, projectRef, key);
  const encrypted = await readFile(backupPath);
  assert.equal(encrypted.includes(source), false);
  const metadata = await verifyEncryptedBackup(backupPath, key, projectRef);
  assert.equal(metadata.projectRef, projectRef);
  await decryptBackupToStream(backupPath, key, output, projectRef);
  assert.deepEqual(Buffer.concat(restoredChunks), source);
  await assert.rejects(verifyEncryptedBackup(backupPath, Buffer.alloc(32, 12)), /authenticate|Unsupported state|bad decrypt/i);
  await assert.rejects(verifyEncryptedBackup(backupPath, key, 'zzzzzzzzzzzzzzzzzzzz'), /different Supabase project/);
  encrypted[encrypted.length - 1] ^= 0x01;
  await writeFile(corruptPath, encrypted);
  await assert.rejects(verifyEncryptedBackup(corruptPath, key), /authenticate|Unsupported state|bad decrypt/i);
  process.stdout.write('PASS encrypted backup hides fixture data and restores after authentication\n');
  process.stdout.write('PASS invalid key, altered backup, and wrong project reference are rejected\n');
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
