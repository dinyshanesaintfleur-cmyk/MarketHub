import { createReadStream, createWriteStream } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { pipeline, finished } from 'node:stream/promises';
import { Writable } from 'node:stream';

const MAGIC = Buffer.from('MHBK1', 'ascii');
const PROJECT_REF_BYTES = 20;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + PROJECT_REF_BYTES + IV_BYTES;

function validateKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('Backup encryption key must be exactly 32 bytes.');
}

function validateProjectRef(projectRef) {
  if (!/^[a-z0-9]{20}$/.test(projectRef || '')) throw new Error('Backup project reference is invalid.');
}

function createHeader(projectRef, iv) {
  validateProjectRef(projectRef);
  const header = Buffer.alloc(HEADER_BYTES);
  MAGIC.copy(header, 0);
  header.write(projectRef, MAGIC.length, PROJECT_REF_BYTES, 'ascii');
  iv.copy(header, MAGIC.length + PROJECT_REF_BYTES);
  return header;
}

async function readArchiveParts(filePath, key, expectedProjectRef) {
  validateKey(key);
  const file = await open(filePath, 'r');
  try {
    const { size } = await file.stat();
    if (size < HEADER_BYTES + TAG_BYTES) throw new Error('Encrypted backup is truncated.');
    const header = Buffer.alloc(HEADER_BYTES);
    const tag = Buffer.alloc(TAG_BYTES);
    await file.read(header, 0, HEADER_BYTES, 0);
    await file.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
    if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Encrypted backup format is not recognized.');
    const projectRef = header.subarray(MAGIC.length, MAGIC.length + PROJECT_REF_BYTES).toString('ascii');
    validateProjectRef(projectRef);
    if (expectedProjectRef && projectRef !== expectedProjectRef) throw new Error('Encrypted backup belongs to a different Supabase project.');
    return {
      size,
      projectRef,
      iv: header.subarray(MAGIC.length + PROJECT_REF_BYTES),
      tag,
      ciphertextStart: HEADER_BYTES,
      ciphertextEnd: size - TAG_BYTES - 1,
    };
  } finally {
    await file.close();
  }
}

function makeDiscardStream() {
  return new Writable({ write(_chunk, _encoding, callback) { callback(); } });
}

async function decryptPass(filePath, parts, key, destination) {
  const decipher = createDecipheriv('aes-256-gcm', key, parts.iv);
  decipher.setAuthTag(parts.tag);
  await pipeline(createReadStream(filePath, { start: parts.ciphertextStart, end: parts.ciphertextEnd }), decipher, destination);
}

export async function encryptStreamToBackup(source, outputPath, projectRef, key) {
  validateKey(key);
  const iv = randomBytes(IV_BYTES);
  const tempPath = `${outputPath}.${randomUUID()}.cipher-tmp`;
  let outputCreated = false;
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    await pipeline(source, cipher, createWriteStream(tempPath, { flags: 'wx', mode: 0o600 }));
    const tag = cipher.getAuthTag();
    const output = createWriteStream(outputPath, { flags: 'wx', mode: 0o600 });
    outputCreated = true;
    output.write(createHeader(projectRef, iv));
    await pipeline(createReadStream(tempPath), output, { end: false });
    output.end(tag);
    await finished(output);
    return outputPath;
  } catch (error) {
    if (outputCreated) await rm(outputPath, { force: true });
    throw error;
  } finally {
    source.destroy();
    await rm(tempPath, { force: true });
  }
}

export async function verifyEncryptedBackup(filePath, key, expectedProjectRef) {
  const parts = await readArchiveParts(filePath, key, expectedProjectRef);
  await decryptPass(filePath, parts, key, makeDiscardStream());
  return { projectRef: parts.projectRef, size: parts.size };
}

export async function decryptBackupToStream(filePath, key, destination, expectedProjectRef) {
  const parts = await readArchiveParts(filePath, key, expectedProjectRef);
  await decryptPass(filePath, parts, key, destination);
}
