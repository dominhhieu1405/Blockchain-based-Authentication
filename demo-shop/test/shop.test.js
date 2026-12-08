// Kiểm thử tích hợp: chạy BlockAuth Server thật (chế độ offline) + Demo Shop, mô phỏng trình duyệt
// đi hết luồng: /login -> /authorize -> ký SIWE -> /callback -> phiên cửa hàng -> phân quyền theo role.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer, makeWallet } from '../../server/test/helpers.js';
import { loadConfig } from '../src/config.js';
import { createShop, signSession, SESSION_COOKIE, STATE_COOKIE } from '../src/app.js';
import { BlockAuthClient } from '../src/blockauth.js';

const admin = makeWallet();
const alice = makeWallet();
const bob = makeWallet();
const RELAXED = { nonce: { limit: 1000, windowMs: 60000 }, verify: { limit: 1000, windowMs: 60000 }, token: { limit: 1000, windowMs: 60000 } };

let S, shop, shopBase, app, adminClient, shopConfig;

async function freePort() {
  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const { port } = probe.address();
  await new Promise((r) => probe.close(r));
  return port;
}

before(async () => {
  S = await startServer({ admins: [admin], limits: RELAXED });
  const port = await freePort();
  shopBase = `http://127.0.0.1:${port}`;
  adminClient = S.client();
  await adminClient.login(admin);
  app = (await adminClient.call('/api/admin/apps', { body: { name: 'Demo Shop', redirect_uris: [`${shopBase}/callback`] } })).data;
  shopConfig = loadConfig({ NODE_ENV: 'test', PORT: String(port), PUBLIC_ORIGIN: shopBase, BLOCKAUTH_URL: S.base, CLIENT_ID: app.client_id, CLIENT_SECRET: app.client_secret });
  shop = createShop({ config: shopConfig });
  await new Promise((r) => shop.listen(port, '127.0.0.1', r));
});
after(async () => {
  shop.closeAllConnections?.();
  await new Promise((r) => shop.close(r));
  await S.close();
});

/** Trình duyệt tối giản cho cửa hàng: cookie jar + không tự theo redirect. */
function browser() {
  const jar = new Map();
  async function get(url, { method = 'GET', headers = {} } = {}) {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(url, { method, headers: { ...headers, ...(cookie ? { cookie } : {}) }, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i), value = pair.slice(i + 1);
      if (attrs.some((a) => a.trim() === 'Max-Age=0')) jar.delete(name);
      else jar.set(name, value);
    }
    return { status: res.status, location: res.headers.get('location'), text: await res.text(), headers: res.headers };
  }
  return { get, jar };
}

/** Đi hết luồng đăng nhập; trả về trình duyệt đã có phiên cửa hàng. */
async function signInToShop(wallet) {
  const b = browser();
  const start = await b.get(`${shopBase}/login`);
  assert.equal(start.status, 302);
  const authorize = new URL(start.location);
  assert.equal(authorize.origin + authorize.pathname, `${S.base}/authorize`);
  const p = Object.fromEntries(authorize.searchParams);
  assert.equal(p.client_id, app.client_id);
  assert.equal(p.redirect_uri, `${shopBase}/callback`);
  assert.equal(p.response_type, 'code');
  assert.ok(b.jar.has(STATE_COOKIE));

  const portal = S.client();
  assert.equal((await portal.call(authorize.pathname + authorize.search)).status, 200);
  const verified = await portal.login(wallet, { client_id: p.client_id, redirect_uri: p.redirect_uri, state: p.state });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));

  const cb = await b.get(verified.data.redirect_url);
  assert.equal(cb.status, 302, cb.text);
  assert.equal(cb.location, '/account');
  assert.ok(b.jar.has(SESSION_COOKIE));
  assert.ok(!b.jar.has(STATE_COOKIE), 'state cookie is cleared after use');
  return { b, redirectUrl: verified.data.redirect_url };
}

describe('sign in with BlockAuth', () => {
  test('home page offers the BlockAuth button with security headers', async () => {
    const r = await browser().get(`${shopBase}/`);
    assert.equal(r.status, 200);
    assert.match(r.text, /Đăng nhập bằng BlockAuth/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal((await browser().get(`${shopBase}/shop.css`)).status, 200);
  });

  test('full flow creates a shop session with the wallet address and role', async () => {
    const { b } = await signInToShop(alice);
    const acc = await b.get(`${shopBase}/account`);
    assert.equal(acc.status, 200);
    assert.ok(acc.text.includes(alice.address));
    assert.match(acc.text, /Người dùng/);
    assert.equal((await b.get(`${shopBase}/admin`)).status, 403);
  });

  test('a wallet with the ADMIN app role reaches the shop admin page', async () => {
    await adminClient.call('/api/admin/dev/roles', { method: 'PUT', body: { client_id: app.client_id, address: bob.address, role: 'ADMIN' } });
    const { b } = await signInToShop(bob);
    const r = await b.get(`${shopBase}/admin`);
    assert.equal(r.status, 200);
    assert.match(r.text, /Quản trị cửa hàng/);
  });

  test('callback rejects a missing or mismatched state (CSRF)', async () => {
    const { redirectUrl } = await signInToShop(alice);
    const attacker = browser(); // không có cookie state
    const r = await attacker.get(redirectUrl);
    assert.equal(r.status, 400);
    assert.match(r.text, /invalid_state/);
    assert.ok(!attacker.jar.has(SESSION_COOKIE));
  });

  test('an authorization code cannot be used twice', async () => {
    const b = browser();
    const start = await b.get(`${shopBase}/login`);
    const p = Object.fromEntries(new URL(start.location).searchParams);
    const v = await S.client().login(alice, { client_id: p.client_id, redirect_uri: p.redirect_uri, state: p.state });
    const state = b.jar.get(STATE_COOKIE);
    assert.equal((await b.get(v.data.redirect_url)).status, 302);
    b.jar.set(STATE_COOKIE, state); // kẻ tấn công phát lại cùng URL callback
    const replay = await b.get(v.data.redirect_url);
    assert.equal(replay.status, 400);
    assert.match(replay.text, /invalid_grant/);
  });

  test('BlockAuth errors returned to the callback are shown, not trusted', async () => {
    const r = await browser().get(`${shopBase}/callback?error=access_denied&error_description=No`);
    assert.equal(r.status, 400);
    assert.match(r.text, /access_denied/);
  });

  test('logout clears the session; cross-site logout is refused', async () => {
    const { b } = await signInToShop(alice);
    const foreign = await b.get(`${shopBase}/logout`, { method: 'POST', headers: { origin: 'http://evil.example' } });
    assert.equal(foreign.status, 403);
    assert.ok(b.jar.has(SESSION_COOKIE));
    assert.equal((await b.get(`${shopBase}/logout`, { method: 'POST', headers: { 'sec-fetch-site': 'cross-site', origin: 'null' } })).status, 403);
    assert.equal((await b.get(`${shopBase}/logout`, { method: 'POST' })).status, 403, 'no Origin and no Sec-Fetch-Site');
    // Chrome gửi Origin: null + Sec-Fetch-Site: same-origin khi submit form với referrer policy chặt
    const out = await b.get(`${shopBase}/logout`, { method: 'POST', headers: { origin: 'null', 'sec-fetch-site': 'same-origin' } });
    assert.equal(out.status, 302);
    assert.ok(!b.jar.has(SESSION_COOKIE));
    assert.equal((await b.get(`${shopBase}/account`)).location, '/');
  });

  test('a forged or tampered session cookie is ignored', async () => {
    const b = browser();
    const forged = signSession({ sub: alice.address, role: 'ADMIN', exp: Math.floor(Date.now() / 1000) + 600 }, 'not-the-shop-secret-not-the-shop-secret');
    b.jar.set(SESSION_COOKIE, forged);
    assert.equal((await b.get(`${shopBase}/admin`)).location, '/');
  });
});

describe('ID token verification', () => {
  const claims = (over = {}) => {
    const iat = Math.floor(Date.now() / 1000);
    return { iss: S.base, aud: app.client_id, sub: alice.address, iat, exp: iat + 600, role: 'USER', ...over };
  };
  const client = () => new BlockAuthClient({ issuer: S.base, clientId: app.client_id, clientSecret: 'x', redirectUri: `${shopBase}/callback` });

  test('accepts a token signed by BlockAuth for this shop', async () => {
    const c = await client().verifyIdToken(S.signingKey.sign(claims()));
    assert.equal(c.sub, alice.address);
  });

  test('rejects wrong audience, wrong issuer, expiry and tampering', async () => {
    const v = client();
    await assert.rejects(v.verifyIdToken(S.signingKey.sign(claims({ aud: 'ba_other' }))), /không dành cho cửa hàng này/);
    await assert.rejects(v.verifyIdToken(S.signingKey.sign(claims({ iss: 'http://evil.example' }))), /issuer/);
    await assert.rejects(v.verifyIdToken(S.signingKey.sign(claims({ exp: 1 }))), /hết hạn/);
    const [h, , s] = S.signingKey.sign(claims()).split('.');
    const forgedPayload = Buffer.from(JSON.stringify(claims({ role: 'ADMIN' }))).toString('base64url');
    await assert.rejects(v.verifyIdToken(`${h}.${forgedPayload}.${s}`), /sai chữ ký/);
    const none = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    await assert.rejects(v.verifyIdToken(`${none}.${forgedPayload}.`), /ES256/);
  });
});

test('an unconfigured shop explains the setup instead of redirecting', async () => {
  const port = await freePort();
  const s = createShop({ config: loadConfig({ NODE_ENV: 'test', PORT: String(port), BLOCKAUTH_URL: S.base }) });
  await new Promise((r) => s.listen(port, '127.0.0.1', r));
  const r = await fetch(`http://127.0.0.1:${port}/login`, { redirect: 'manual' });
  s.closeAllConnections?.();
  await new Promise((r2) => s.close(r2));
  assert.equal(r.status, 503);
  assert.match(await r.text(), /chưa được cấu hình/);
});
