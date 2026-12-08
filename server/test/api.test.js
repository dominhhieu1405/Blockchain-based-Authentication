import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { verifyES256 } from '../src/jwt.js';
import { makeWallet, siweMessage, startServer } from './helpers.js';

const admin = makeWallet();
const alice = makeWallet();
const bob = makeWallet();
let S;

// Nới giới hạn tần suất cho bộ test chính (giới hạn thật được kiểm tra riêng ở cuối file).
const RELAXED = { nonce: { limit: 1000, windowMs: 60000 }, verify: { limit: 1000, windowMs: 60000 }, token: { limit: 1000, windowMs: 60000 } };
before(async () => { S = await startServer({ admins: [admin], limits: RELAXED }); });
after(async () => { await S.close(); });

/** Admin tạo ứng dụng Demo Shop, trả về { client_id, client_secret } */
async function createShop(name = 'Demo Shop', redirect = 'http://localhost:3000/callback') {
  const a = S.client();
  assert.equal((await a.login(admin)).status, 200);
  const r = await a.call('/api/admin/apps', { body: { name, redirect_uris: [redirect] } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return { ...r.data, redirect, adminClient: a };
}

describe('static portal', () => {
  test('serves the portal with security headers', async () => {
    const r = await S.client().call('/');
    assert.equal(r.status, 200);
    assert.match(r.data, /BlockAuth/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal((await S.client().call('/app.js')).status, 200);
    assert.equal((await S.client().call('/login')).status, 200);
  });

  test('/config.js is generated from the server configuration', async () => {
    const r = await S.client().call('/config.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/javascript/);
    const json = JSON.parse(r.data.match(/export const config = (.*);/)[1]);
    assert.deepEqual(json, { chainId: 11155111, registry: '', shopUrl: '', registryMode: 'offline' });
  });

  test('blocks path traversal', async () => {
    for (const p of ['/..%2fserver%2fpackage.json', '/%2e%2e/server/package.json']) {
      assert.equal((await S.client().call(p)).status, 404, p);
    }
  });
});

describe('wallet sign-in (SIWE)', () => {
  test('nonce is alphanumeric and single-use', async () => {
    const c = S.client();
    const { data } = await c.call('/api/auth/nonce');
    assert.match(data.nonce, /^[a-zA-Z0-9]{24}$/);
    const message = siweMessage({ host: S.config.host, origin: S.base, address: alice.address, chainId: 11155111, nonce: data.nonce, issuedAt: S.clock.now });
    const body = { message, signature: alice.sign(message) };
    assert.equal((await c.call('/api/auth/verify', { body })).status, 200);
    const replay = await c.call('/api/auth/verify', { body });
    assert.equal(replay.status, 400);
    assert.equal(replay.data.code, 'INVALID_NONCE');
  });

  test('successful login creates an HttpOnly session used by /api/me', async () => {
    const c = S.client();
    const r = await c.login(alice);
    assert.equal(r.status, 200);
    assert.equal(r.data.address, alice.address);
    assert.match(r.headers.get('set-cookie'), /ba_session=.+HttpOnly; SameSite=Lax/);
    const me = await c.call('/api/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.address, alice.address);
    assert.equal(me.data.status, 'Active');
    assert.ok(me.data.history.length >= 1);
  });

  test('rejects a signature from another wallet', async () => {
    const c = S.client();
    const { data } = await c.call('/api/auth/nonce');
    const message = siweMessage({ host: S.config.host, origin: S.base, address: alice.address, chainId: 11155111, nonce: data.nonce, issuedAt: S.clock.now });
    const r = await c.call('/api/auth/verify', { body: { message, signature: bob.sign(message) } });
    assert.equal(r.status, 401);
    assert.equal(r.data.code, 'INVALID_SIGNATURE');
  });

  test('rejects wrong domain, wrong chain and expired messages', async () => {
    const c = S.client();
    assert.equal((await c.login(alice, {}, { host: 'evil.example' })).data.code, 'DOMAIN_MISMATCH');
    assert.equal((await c.login(alice, {}, { chainId: 1 })).data.code, 'WRONG_CHAIN');
    assert.equal((await c.login(alice, {}, { issuedAt: S.clock.now - 400000 })).data.code, 'MESSAGE_EXPIRED');
  });

  test('requires the portal Origin (CSRF protection)', async () => {
    const evil = S.client();
    const { data } = await evil.call('/api/auth/nonce');
    const message = siweMessage({ host: S.config.host, origin: S.base, address: alice.address, chainId: 11155111, nonce: data.nonce, issuedAt: S.clock.now });
    const r2 = await evil.call('/api/auth/verify', { body: { message, signature: alice.sign(message) }, origin: 'http://evil.example' });
    assert.equal(r2.status, 403);
    assert.equal(r2.data.code, 'BAD_ORIGIN');
  });

  test('logout revokes the session', async () => {
    const c = S.client();
    await c.login(alice);
    assert.equal((await c.call('/api/auth/logout', { body: {} })).status, 200);
    const me = await c.call('/api/me');
    assert.equal(me.status, 401);
    assert.equal(me.data.code, 'NOT_SIGNED_IN');
  });

  test('disabled and unregistered identities cannot sign in', async () => {
    const a = S.client();
    await a.login(admin);
    const carol = makeWallet();
    let r = await a.call(`/api/admin/dev/identities/${carol.address}`, { method: 'PUT', body: { active: false } });
    assert.equal(r.status, 200);
    r = await S.client().login(carol);
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'IDENTITY_DISABLED');
    await a.call(`/api/admin/dev/identities/${carol.address}`, { method: 'PUT', body: { registered: false, active: true } });
    r = await S.client().login(carol);
    assert.equal(r.data.code, 'IDENTITY_NOT_REGISTERED');
    const logs = (await a.call('/api/admin/overview')).data.logs;
    assert.ok(logs.some((l) => l.address === carol.address && l.result === 'IDENTITY_DISABLED'));
  });
});

describe('administration', () => {
  test('only ADMIN wallets reach admin APIs', async () => {
    const c = S.client();
    assert.equal((await c.call('/api/admin/overview')).status, 401);
    await c.login(bob);
    const r = await c.call('/api/admin/overview');
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'NOT_ADMIN');
    assert.equal((await c.call('/api/admin/apps', { body: { name: 'x', redirect_uris: ['https://x.example/cb'] } })).status, 403);
  });

  test('admin creates, lists, updates an app; secret is never listed', async () => {
    const shop = await createShop('Shop A');
    assert.match(shop.client_id, /^ba_/);
    assert.ok(shop.client_secret.length >= 40);
    assert.match(shop.app_id, /^0x[0-9a-f]{64}$/);
    const list = await shop.adminClient.call('/api/admin/apps');
    const found = list.data.apps.find((a) => a.client_id === shop.client_id);
    assert.ok(found && !('client_secret' in found) && !('secret_hash' in found));
    const bad = await shop.adminClient.call('/api/admin/apps', { body: { name: 'x', redirect_uris: ['http://shop.example/cb'] } });
    assert.equal(bad.data.code, 'INVALID_REDIRECT_URI');
    const upd = await shop.adminClient.call(`/api/admin/apps/${shop.client_id}`, { method: 'PATCH', body: { name: 'Shop A2' } });
    assert.equal(upd.data.name, 'Shop A2');
    const ov = await shop.adminClient.call('/api/admin/overview');
    assert.ok(ov.data.apps.some((a) => a.client_id === shop.client_id));
    assert.ok(ov.data.users.some((u) => u.address === admin.address));
  });
});

describe('OAuth 2.0 authorization code flow', () => {
  test('/authorize validates client, redirect_uri and state before showing the wallet page', async () => {
    const shop = await createShop('Shop B');
    const c = S.client();
    const q = (p) => '/authorize?' + new URLSearchParams(p);
    const ok = await c.call(q({ client_id: shop.client_id, redirect_uri: shop.redirect, state: 'abcdefgh123', response_type: 'code' }));
    assert.equal(ok.status, 200);
    assert.match(ok.data, /<main id="app"/);
    const badRedirect = await c.call(q({ client_id: shop.client_id, redirect_uri: 'https://evil.example/cb', state: 'abcdefgh123' }));
    assert.equal(badRedirect.status, 400);
    assert.match(badRedirect.data, /INVALID_REDIRECT_URI/);
    assert.equal((await c.call(q({ client_id: 'nope', redirect_uri: shop.redirect, state: 'abcdefgh123' }))).status, 400);
    assert.equal((await c.call(q({ client_id: shop.client_id, redirect_uri: shop.redirect }))).status, 400);
  });

  test('full flow: sign -> code -> token -> verified ID token', async () => {
    const shop = await createShop('Shop C');
    // Admin gán vai trò ADMIN cho alice trong Shop C (chế độ offline)
    await shop.adminClient.call('/api/admin/dev/roles', { method: 'PUT', body: { client_id: shop.client_id, address: alice.address, role: 'ADMIN' } });

    const browser = S.client();
    const state = 'state-' + Math.random().toString(36).slice(2);
    const r = await browser.login(alice, { client_id: shop.client_id, redirect_uri: shop.redirect, state });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const redirect = new URL(r.data.redirect_url);
    assert.equal(redirect.origin + redirect.pathname, shop.redirect);
    assert.equal(redirect.searchParams.get('state'), state);
    const code = redirect.searchParams.get('code');
    assert.ok(code.length >= 40);

    // Máy chủ của Demo Shop đổi code lấy token (client_secret_basic)
    const shopServer = S.client();
    const basic = 'Basic ' + Buffer.from(`${shop.client_id}:${shop.client_secret}`).toString('base64');
    const tok = await shopServer.call('/api/oauth/token', { form: { grant_type: 'authorization_code', code, redirect_uri: shop.redirect }, headers: { authorization: basic }, origin: null });
    assert.equal(tok.status, 200, JSON.stringify(tok.data));
    assert.equal(tok.data.token_type, 'Bearer');
    assert.equal(tok.headers.get('cache-control'), 'no-store');

    const jwks = (await shopServer.call('/.well-known/jwks.json')).data;
    const claims = verifyES256(tok.data.id_token, jwks.keys[0], { issuer: S.base, audience: shop.client_id });
    assert.equal(claims.sub, alice.address);
    assert.equal(claims.role, 'ADMIN');
    assert.equal(claims.chain_id, 11155111);

    const info = await shopServer.call('/api/oauth/userinfo', { headers: { authorization: 'Bearer ' + tok.data.access_token }, origin: null });
    assert.equal(info.data.wallet_address, alice.address);

    // Mã chỉ dùng được một lần
    const again = await shopServer.call('/api/oauth/token', { form: { grant_type: 'authorization_code', code, redirect_uri: shop.redirect }, headers: { authorization: basic }, origin: null });
    assert.equal(again.status, 400);
    assert.equal(again.data.error, 'invalid_grant');

    const disco = (await shopServer.call('/.well-known/openid-configuration')).data;
    assert.equal(disco.token_endpoint, S.base + '/api/oauth/token');
  });

  test('token endpoint rejects wrong secret, wrong redirect_uri and expired codes', async () => {
    const shop = await createShop('Shop D');
    const getCode = async () => {
      const r = await S.client().login(bob, { client_id: shop.client_id, redirect_uri: shop.redirect, state: 'abcdefgh-xyz' });
      return new URL(r.data.redirect_url).searchParams.get('code');
    };
    const exchange = (body) => S.client().call('/api/oauth/token', { body: { grant_type: 'authorization_code', client_id: shop.client_id, redirect_uri: shop.redirect, ...body }, origin: null });

    let r = await exchange({ code: await getCode(), client_secret: 'wrong' });
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'invalid_client');

    r = await exchange({ code: await getCode(), client_secret: shop.client_secret, redirect_uri: 'http://localhost:3000/other' });
    assert.equal(r.data.error, 'invalid_grant');

    const code = await getCode();
    S.clock.now += 61_000;
    r = await exchange({ code, client_secret: shop.client_secret });
    S.clock.now -= 61_000;
    assert.equal(r.data.error, 'invalid_grant');

    r = await exchange({ code: await getCode(), client_secret: shop.client_secret, grant_type: 'password' });
    assert.equal(r.data.error, 'unsupported_grant_type');
  });

  test('rotating the secret invalidates the old one; disabling the app blocks sign-in', async () => {
    const shop = await createShop('Shop E');
    const rot = await shop.adminClient.call(`/api/admin/apps/${shop.client_id}/secret`, { body: {} });
    assert.equal(rot.status, 200);
    const r1 = await S.client().login(alice, { client_id: shop.client_id, redirect_uri: shop.redirect, state: 'abcdefgh-1' });
    const code = new URL(r1.data.redirect_url).searchParams.get('code');
    const old = await S.client().call('/api/oauth/token', { body: { grant_type: 'authorization_code', code, redirect_uri: shop.redirect, client_id: shop.client_id, client_secret: shop.client_secret }, origin: null });
    assert.equal(old.data.error, 'invalid_client');
    const fresh = await S.client().call('/api/oauth/token', { body: { grant_type: 'authorization_code', code, redirect_uri: shop.redirect, client_id: shop.client_id, client_secret: rot.data.client_secret }, origin: null });
    assert.equal(fresh.status, 200);

    await shop.adminClient.call(`/api/admin/apps/${shop.client_id}`, { method: 'PATCH', body: { status: 'DISABLED' } });
    const r2 = await S.client().login(alice, { client_id: shop.client_id, redirect_uri: shop.redirect, state: 'abcdefgh-2' });
    assert.equal(r2.status, 403);
    assert.equal(r2.data.code, 'APP_DISABLED');
  });
});

describe('robustness', () => {
  test('malformed percent-encoding is a client error, not a crash', async () => {
    const shop = await createShop('Shop E');
    const badPath = await shop.adminClient.call('/api/admin/apps/%E0%A4%A/secret', { body: {} });
    assert.equal(badPath.status, 400);
    assert.equal(badPath.data.code, 'BAD_PATH');
    const basic = 'Basic ' + Buffer.from('%E0%A4%A:x').toString('base64');
    const tok = await S.client().call('/api/oauth/token', { form: { grant_type: 'authorization_code', code: 'x', redirect_uri: shop.redirect }, headers: { authorization: basic }, origin: null });
    assert.equal(tok.status, 401);
    assert.equal(tok.data.error, 'invalid_client');
    // Cookie lạ của website khác trên cùng localhost không làm hỏng API
    const r = await fetch(S.base + '/api/auth/nonce', { headers: { cookie: 'shop_x=%E0%A4%A; other=1' } });
    assert.equal(r.status, 200);
  });

  test('admin overview reports registry mode and app status', async () => {
    const shop = await createShop('Shop F');
    const ov = (await shop.adminClient.call('/api/admin/overview')).data;
    assert.equal(ov.registry_mode, 'offline');
    assert.equal(ov.chain_id, 11155111);
    const app = ov.apps.find((a) => a.client_id === shop.client_id);
    assert.deepEqual(app.redirect_uris, [shop.redirect]);
    assert.equal(app.on_chain.registered, true);
  });
});

describe('rate limiting', () => {
  test('nonce endpoint returns 429 after the limit', async () => {
    const T = await startServer({ limits: { nonce: { limit: 3, windowMs: 60000 } } });
    try {
      const c = T.client();
      for (let i = 0; i < 3; i++) assert.equal((await c.call('/api/auth/nonce')).status, 200);
      const r = await c.call('/api/auth/nonce');
      assert.equal(r.status, 429);
      assert.ok(Number(r.headers.get('retry-after')) > 0);
    } finally {
      await T.close();
    }
  });
});
