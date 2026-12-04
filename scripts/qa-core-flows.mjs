import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = path.resolve(os.tmpdir());
const tempDir = await mkdtemp(path.join(tempRoot, 'markethub-qa-'));
const databasePath = path.join(tempDir, 'qa.sqlite');
const uploadPath = path.join(tempDir, 'uploads');
const qaImageDataUrl = `data:image/png;base64,${readFileSync(path.join(projectRoot, 'scripts', 'fixtures', 'qa-image.png')).toString('base64')}`;
const qaVideoDataUrl = `data:video/mp4;base64,${readFileSync(path.join(projectRoot, 'scripts', 'fixtures', 'qa-video-1s.mp4')).toString('base64')}`;
const tooLongVideoDataUrl = `data:video/mp4;base64,${readFileSync(path.join(projectRoot, 'scripts', 'fixtures', 'qa-video-121s.mp4')).toString('base64')}`;
const serverFile = path.join(projectRoot, 'server', 'index.js');

async function getFreePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

const port = await getFreePort();
const origin = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [serverFile], {
  cwd: projectRoot,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: String(port),
    APP_ORIGINS: origin,
    DATABASE_URL: '',
    MARKETHUB_RUNTIME_DATABASE_URL: '',
    DATABASE_PATH: databasePath,
    MARKETHUB_UPLOAD_DIR: uploadPath,
    MESSAGE_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    RESEND_API_KEY: '',
    RESEND_FROM_EMAIL: '',
    PUBLIC_APP_URL: '',
  },
});

let serverOutput = '';
for (const stream of [child.stdout, child.stderr]) {
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => { serverOutput = (serverOutput + chunk).slice(-5000); });
}

const checks = [];
function check(name, passed, detail = '') {
  checks.push({ name, passed: Boolean(passed), ...(detail ? { detail } : {}) });
  if (!passed) throw new Error(`Check failed: ${name}${detail ? ` (${detail})` : ''}`);
}

async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`API exited before ready. ${serverOutput}`);
    try {
      const response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch { /* the server is still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`API readiness timed out. ${serverOutput}`);
}

async function request(account, route, { method = 'GET', body, marked = true, requestOrigin = origin } = {}) {
  const headers = new Headers({ Origin: requestOrigin });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    if (marked) headers.set('X-Markethub-Request', '1');
    headers.set('Content-Type', 'application/json');
  }
  if (account?.cookie) headers.set('Cookie', account.cookie);
  const response = await fetch(new URL(route, origin), {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(8000),
  });
  const setCookie = response.headers.get('set-cookie');
  const sessionCookie = setCookie?.match(/(?:^|,\s*)mh_session=([^;]*)/i)?.[1];
  if (account && sessionCookie !== undefined) account.cookie = `mh_session=${sessionCookie}`;
  let data = {};
  try { data = await response.json(); } catch { /* preserve status for non-JSON routes */ }
  return { status: response.status, data };
}

async function register(accountType, displayName) {
  const account = { cookie: '' };
  const email = `qa-${randomUUID()}@example.test`;
  const password = 'MarketHub-QA-2026!';
  const result = await request(account, '/api/register', {
    method: 'POST',
    body: { email, password, displayName, country: 'Haiti', accountType },
  });
  check(`register ${accountType}`, result.status === 201 && Boolean(result.data.user?.id), String(result.status));
  return { ...account, email, password, user: result.data.user };
}

let failed = null;
let database = null;
try {
  await waitForServer();
  const health = await request(null, '/api/health');
  check('isolated database is SQLite', health.status === 200 && health.data.database === 'sqlite');

  const unmarkedWrite = await request(null, '/api/register', {
    method: 'POST', marked: false,
    body: { email: 'csrf@example.test', password: 'MarketHub-QA-2026!', displayName: 'CSRF Test', country: 'Haiti', accountType: 'buyer' },
  });
  const foreignOriginWrite = await request(null, '/api/register', {
    method: 'POST', requestOrigin: 'https://attacker.invalid',
    body: { email: 'origin@example.test', password: 'MarketHub-QA-2026!', displayName: 'Origin Test', country: 'Haiti', accountType: 'buyer' },
  });
  check('unmarked mutation requests are rejected', unmarkedWrite.status === 403, String(unmarkedWrite.status));
  check('foreign browser origins are rejected', foreignOriginWrite.status === 403, String(foreignOriginWrite.status));

  const buyer = await register('buyer', 'QA Buyer');
  const seller = await register('seller', 'QA Seller');
  const outsider = await register('buyer', 'QA Outsider');

  const anonymousPost = await request(null, '/api/products', {
    method: 'POST',
    body: { title: 'Unauthorized product' },
  });
  check('anonymous product write is rejected', anonymousPost.status === 401, String(anonymousPost.status));

  const buyerProduct = await request(buyer, '/api/products', {
    method: 'POST',
    body: { title: 'QA forbidden product', category: 'QA', price: 10, currency: 'USD', city: 'Port-au-Prince', country: 'Haiti' },
  });
  check('buyer cannot publish seller listings', buyerProduct.status === 403, String(buyerProduct.status));

  const listing = await request(seller, '/api/products', {
    method: 'POST',
    body: { title: 'QA MarketHub Item', category: 'QA', price: 12.5, currency: 'USD', city: 'Port-au-Prince', country: 'Haiti', description: 'Isolated flow test' },
  });
  check('seller publishes listing', listing.status === 201 && listing.data.product?.title === 'QA MarketHub Item', String(listing.status));

  const search = await request(buyer, `/api/search?q=${encodeURIComponent('QA MarketHub Item')}`);
  check('product search finds the listing', search.status === 200 && search.data.products?.some((product) => product.id === listing.data.product.id));

  const followed = await request(buyer, `/api/follows/${seller.user.id}`, { method: 'POST', body: {} });
  const followsList = await request(buyer, '/api/follows');
  check('follow persists to account', followed.status === 200 && followsList.data.sellers?.some((user) => user.id === seller.user.id));
  const unfollowed = await request(buyer, `/api/follows/${seller.user.id}`, { method: 'DELETE' });
  const followsAfterRemoval = await request(buyer, '/api/follows');
  check('unfollow removes the relationship', unfollowed.status === 200 && !followsAfterRemoval.data.sellers?.some((user) => user.id === seller.user.id));

  const post = await request(seller, '/api/posts', { method: 'POST', body: { caption: 'QA comment test' } });
  check('member publishes a post', post.status === 201 && Boolean(post.data.post?.id), String(post.status));
  const photoPost = await request(seller, '/api/posts', {
    method: 'POST', body: { caption: 'QA photo post', imageDataUrl: qaImageDataUrl },
  });
  check('member publishes an actual PNG photo', photoPost.status === 201 && photoPost.data.post?.mediaType === 'image' && photoPost.data.post?.image?.startsWith('/uploads/'), String(photoPost.status));
  const photoFeedByBuyer = await request(buyer, '/api/feed');
  check('another account sees the uploaded photo post', photoFeedByBuyer.data.posts?.some((item) => item.id === photoPost.data.post.id && item.mediaType === 'image'));
  const servedPhoto = await fetch(new URL(photoPost.data.post.image, origin), { signal: AbortSignal.timeout(8000) });
  const servedPhotoBytes = await servedPhoto.arrayBuffer();
  check('published photo is served from isolated upload storage', servedPhoto.status === 200 && servedPhoto.headers.get('content-type')?.includes('image/png') && servedPhotoBytes.byteLength === 111, String(servedPhoto.status));
  const story = await request(seller, '/api/stories', {
    method: 'POST', body: { caption: 'QA 24-hour story', imageDataUrl: qaImageDataUrl },
  });
  const stories = await request(null, '/api/stories');
  const storyDuration = Date.parse(story.data.story?.expiresAt) - Date.parse(story.data.story?.createdAt);
  check('member publishes a story with a 24-hour expiration', story.status === 201 && stories.data.stories?.some((item) => item.id === story.data.story.id) && Math.abs(storyDuration - 86400000) < 5000, String(story.status));
  const storyDb = new DatabaseSync(databasePath);
  storyDb.prepare('UPDATE stories SET expires_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), story.data.story.id);
  storyDb.close();
  const storiesAfterExpiry = await request(null, '/api/stories');
  check('expired stories disappear from the public feed', !storiesAfterExpiry.data.stories?.some((item) => item.id === story.data.story.id));
  const videoPost = await request(seller, '/api/posts', {
    method: 'POST', body: { caption: 'QA 1-second MP4', videoDataUrl: qaVideoDataUrl },
  });
  check('member publishes a valid MP4 video', videoPost.status === 201 && videoPost.data.post?.mediaType === 'video' && videoPost.data.post?.image?.endsWith('.mp4'), String(videoPost.status));
  const videoFeedByBuyer = await request(buyer, '/api/feed');
  check('another account sees the uploaded video post', videoFeedByBuyer.data.posts?.some((item) => item.id === videoPost.data.post.id && item.mediaType === 'video'));
  const servedVideo = await fetch(new URL(videoPost.data.post.image, origin), { signal: AbortSignal.timeout(8000) });
  const servedVideoBytes = await servedVideo.arrayBuffer();
  check('published video is served from isolated upload storage', servedVideo.status === 200 && servedVideo.headers.get('content-type')?.includes('video/mp4') && servedVideoBytes.byteLength > 0, String(servedVideo.status));
  const tooLongVideo = await request(seller, '/api/posts', {
    method: 'POST', body: { caption: 'QA 121-second MP4', videoDataUrl: tooLongVideoDataUrl },
  });
  check('MP4 videos over two minutes are rejected', tooLongVideo.status === 400 && /2 minutes/.test(tooLongVideo.data.error || ''), String(tooLongVideo.status));
  const comment = await request(buyer, `/api/posts/${post.data.post.id}/comments`, { method: 'POST', body: { text: 'QA comment persists' } });
  const comments = await request(null, `/api/posts/${post.data.post.id}/comments`);
  check('comment is returned after publish', comment.status === 201 && comments.data.comments?.some((item) => item.text === 'QA comment persists'));

  const liked = await request(buyer, `/api/posts/${post.data.post.id}/like`, { method: 'POST', body: {} });
  const feed = await request(buyer, '/api/feed');
  check('like updates the feed', liked.status === 200 && feed.data.posts?.some((item) => item.id === post.data.post.id && item.likeCount === 1));
  const unliked = await request(buyer, `/api/posts/${post.data.post.id}/like`, { method: 'DELETE' });
  check('unlike succeeds', unliked.status === 200);

  const conversation = await request(buyer, '/api/conversations', { method: 'POST', body: { userId: seller.user.id } });
  check('followed user can start a conversation', conversation.status === 201 && Boolean(conversation.data.conversationId));
  const conversationId = conversation.data.conversationId;
  const secretText = 'Private QA message 8fc3d1';
  const sent = await request(buyer, `/api/conversations/${conversationId}/messages`, { method: 'POST', body: { text: secretText } });
  const receivedBySeller = await request(seller, `/api/conversations/${conversationId}/messages`);
  const deniedToOutsider = await request(outsider, `/api/conversations/${conversationId}/messages`);
  const deniedWriteToOutsider = await request(outsider, `/api/conversations/${conversationId}/messages`, {
    method: 'POST', body: { text: 'Unauthorized private message' },
  });
  check('message is readable by the other participant', sent.status === 201 && receivedBySeller.data.messages?.some((item) => item.text === secretText));
  check('non-participant cannot read conversation', deniedToOutsider.status === 404, String(deniedToOutsider.status));
  check('non-participant cannot send to conversation', deniedWriteToOutsider.status === 404, String(deniedWriteToOutsider.status));

  database = new DatabaseSync(databasePath);
  const stored = database.prepare('SELECT ciphertext FROM messages WHERE conversation_id=?').get(conversationId);
  check('message is encrypted at rest', Boolean(stored?.ciphertext) && !stored.ciphertext.includes(secretText));
  database.close();
  database = null;

  const roleChanged = await request(buyer, '/api/account/type', { method: 'POST', body: { accountType: 'seller' } });
  const changedSession = await request(buyer, '/api/session');
  check('account can switch buyer to seller', roleChanged.status === 200 && changedSession.data.user?.accountType === 'seller');
  const roleRestored = await request(buyer, '/api/account/type', { method: 'POST', body: { accountType: 'buyer' } });
  check('account can switch back to buyer', roleRestored.status === 200 && roleRestored.data.user?.accountType === 'buyer');

  const privacy = await request(seller, '/api/settings/privacy', {
    method: 'POST', body: { discoverable: true, showCountry: true, messagePermission: 'nobody' },
  });
  const blockedConversation = await request(outsider, '/api/conversations', { method: 'POST', body: { userId: seller.user.id } });
  check('privacy setting blocks new messages', privacy.status === 200 && blockedConversation.status === 403, `${privacy.status}/${blockedConversation.status}`);
  await request(seller, '/api/settings/privacy', { method: 'POST', body: { discoverable: true, showCountry: true, messagePermission: 'everyone' } });

  await request(outsider, '/api/account/type', { method: 'POST', body: { accountType: 'seller' } });
  const sellerConversation = await request(outsider, '/api/conversations', { method: 'POST', body: { userId: seller.user.id } });
  const sellerMessage = await request(outsider, `/api/conversations/${sellerConversation.data.conversationId}/messages`, {
    method: 'POST', body: { text: 'Seller-to-seller purchase inquiry' },
  });
  const sellerMessageReceived = await request(seller, `/api/conversations/${sellerConversation.data.conversationId}/messages`);
  check('seller can contact another seller to buy', sellerConversation.status === 201 && sellerMessage.status === 201
    && sellerMessageReceived.data.messages?.some((item) => item.text === 'Seller-to-seller purchase inquiry'));

  const recovery = await request(null, '/api/forgot-password', { method: 'POST', body: { email: buyer.email } });
  const resetUrl = recovery.data.resetUrl ? new URL(recovery.data.resetUrl) : null;
  const token = resetUrl?.searchParams.get('resetToken');
  check('password recovery creates a one-time test link', recovery.status === 202 && Boolean(token));
  const changedPassword = await request(null, '/api/reset-password', { method: 'POST', body: { token, password: 'MarketHub-QA-New-2026!' } });
  const oldSession = await request(buyer, '/api/session');
  const oldLogin = await request(null, '/api/login', { method: 'POST', body: { email: buyer.email, password: buyer.password } });
  const newLoginAccount = { cookie: '' };
  const newLogin = await request(newLoginAccount, '/api/login', { method: 'POST', body: { email: buyer.email, password: 'MarketHub-QA-New-2026!' } });
  check('password reset invalidates sessions and enables new password', changedPassword.status === 200 && oldSession.data.user === null && oldLogin.status === 401 && newLogin.status === 200);

  const logout = await request(newLoginAccount, '/api/logout', { method: 'POST', body: {} });
  const loggedOut = await request(newLoginAccount, '/api/session');
  check('logout clears the account session', logout.status === 200 && loggedOut.data.user === null);

  const invalidVideo = await request(seller, '/api/posts', {
    method: 'POST', body: { caption: 'Invalid video fixture', videoDataUrl: 'data:video/mp4;base64,AAAA' },
  });
  check('invalid MP4 uploads are rejected', invalidVideo.status === 400, String(invalidVideo.status));

  const postBursts = await Promise.all(Array.from({ length: 5 }, () => request(null, '/api/posts', {
    method: 'POST', body: { caption: 'Unauthenticated upload flood attempt' },
  })));
  check('media publication bursts are rate-limited', postBursts.some((result) => result.status === 429));
} catch (error) {
  failed = error;
} finally {
  database?.close();
  if (child.exitCode === null) {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 3000);
      child.once('exit', () => { clearTimeout(timeout); resolve(); });
    });
  }
  const resolvedTempDir = path.resolve(tempDir);
  if (!resolvedTempDir.startsWith(`${tempRoot}${path.sep}`)) throw new Error('Refusing to remove a QA directory outside the OS temp folder.');
  await rm(resolvedTempDir, { recursive: true, force: true });
}

console.log(JSON.stringify({ passed: checks.filter((item) => item.passed).length, total: checks.length, checks }, null, 2));
if (failed) {
  console.error(failed.message);
  if (serverOutput) console.error(serverOutput);
  process.exitCode = 1;
}
