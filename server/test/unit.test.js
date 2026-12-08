import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toChecksumAddress, isValidChecksum, hashPersonalMessage, recoverPersonalSignAddress, selector, toHex, appIdFor, keccakHex,
} from '../src/eth.js';
import { parseSiweMessage, validateSiweFields } from '../src/siwe.js';
import { SigningKey, signHS256, verifyHS256, verifyES256 } from '../src/jwt.js';
import { decodeRole, ADMIN_ROLE } from '../src/registry.js';
import { validateRedirectUris } from '../src/routes/portal.js';
import { RateLimiter, clientIp } from '../src/http.js';
import { makeWallet, siweMessage } from './helpers.js';

test('EIP-55 checksum (vector from the EIP)', () => {
  assert.equal(toChecksumAddress('0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed'), '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed');
  assert.ok(isValidChecksum('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'));
  assert.ok(!isValidChecksum('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD'));
});

test('EIP-191 hash matches ethers.hashMessage("hello world")', () => {
  assert.equal('0x' + toHex(hashPersonalMessage('hello world')), '0xd9eba16ed0ecae432b71fe008c98cc872bb4cc214d3220a36f365326cf807d68');
});

test('recovers the Hardhat account #0 address from a personal_sign signature', () => {
  const w = makeWallet('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
  assert.equal(w.address, '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
  const sig = w.sign('Sign in to BlockAuth');
  assert.equal(recoverPersonalSignAddress('Sign in to BlockAuth', sig), w.address);
  assert.notEqual(recoverPersonalSignAddress('Sign in to BlockAuth!', sig), w.address);
  assert.throws(() => recoverPersonalSignAddress('x', '0x1234'));
  assert.throws(() => recoverPersonalSignAddress('x', sig.slice(0, -2) + '1d')); // v = 29
});

test('function selectors and role ids', () => {
  assert.equal(selector('hasRole(bytes32,address)'), '0x91d14854');
  assert.equal(selector('transfer(address,uint256)'), '0xa9059cbb');
  assert.equal(ADMIN_ROLE, keccakHex('ADMIN_ROLE'));
  assert.equal(decodeRole('0x' + '0'.repeat(64)), 'USER');
  assert.equal(decodeRole(keccakHex('ADMIN')), 'ADMIN');
  assert.equal(decodeRole('0x' + Buffer.from('ADMIN').toString('hex').padEnd(64, '0')), 'ADMIN');
  assert.match(appIdFor('ba_test'), /^0x[0-9a-f]{64}$/);
});

const ctx = { host: 'localhost:3001', origin: 'http://localhost:3001', chainId: 11155111, clockSkewMs: 60000, maxAgeMs: 300000 };

test('parses the SIWE message produced by the portal', () => {
  const w = makeWallet();
  const now = Date.now();
  const msg = siweMessage({ host: ctx.host, origin: ctx.origin, pathname: '/authorize', address: w.address, chainId: 11155111, nonce: 'abcDEF123456', issuedAt: now });
  const f = parseSiweMessage(msg);
  assert.equal(f.domain, 'localhost:3001');
  assert.equal(f.address, w.address);
  assert.equal(f.statement, 'Sign in to BlockAuth.');
  assert.equal(f.uri, 'http://localhost:3001/authorize');
  assert.equal(f.nonce, 'abcDEF123456');
  assert.doesNotThrow(() => validateSiweFields(f, { ...ctx, now }));
});

test('rejects malformed or mismatching SIWE messages', () => {
  const w = makeWallet();
  const now = Date.now();
  const base = { host: ctx.host, origin: ctx.origin, address: w.address, chainId: 11155111, nonce: 'abcDEF123456', issuedAt: now };
  const code = (fn) => { try { fn(); return 'OK'; } catch (e) { return e.code; } };
  const check = (opts, c = ctx, t = now) => code(() => validateSiweFields(parseSiweMessage(siweMessage({ ...base, ...opts })), { ...c, now: t }));

  assert.equal(code(() => parseSiweMessage('hello')), 'INVALID_MESSAGE');
  assert.equal(code(() => parseSiweMessage(siweMessage(base) + '\nExtra: 1')), 'INVALID_MESSAGE');
  assert.equal(code(() => parseSiweMessage(siweMessage({ ...base, nonce: 'short' }))), 'INVALID_MESSAGE');
  const badCase = w.address.slice(0, 2) + [...w.address.slice(2)].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join('');
  if (badCase.slice(2) !== badCase.slice(2).toLowerCase()) assert.equal(code(() => parseSiweMessage(siweMessage({ ...base, address: badCase }))), 'INVALID_MESSAGE');

  assert.equal(check({ host: 'evil.example' }), 'DOMAIN_MISMATCH');
  assert.equal(check({ origin: 'http://evil.example' }), 'DOMAIN_MISMATCH');
  assert.equal(check({ chainId: 1 }), 'WRONG_CHAIN');
  assert.equal(check({}, ctx, now + 301000), 'MESSAGE_EXPIRED');
  assert.equal(check({ issuedAt: now + 120000 }), 'MESSAGE_NOT_YET_VALID');
});

test('ES256 tokens verify with the public JWK and reject tampering', () => {
  const key = SigningKey.loadOrCreate('');
  const exp = Math.floor(Date.now() / 1000) + 60;
  const token = key.sign({ iss: 'http://x', aud: 'c1', sub: '0xabc', exp });
  assert.equal(verifyES256(token, key.jwk, { issuer: 'http://x', audience: 'c1' }).sub, '0xabc');
  assert.throws(() => verifyES256(token, key.jwk, { audience: 'other' }));
  const [h, p, s] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ iss: 'http://x', aud: 'c1', sub: '0xdef', exp })).toString('base64url');
  assert.throws(() => verifyES256(`${h}.${forged}.${s}`, key.jwk));
  assert.throws(() => verifyES256(key.sign({ exp: 1 }), key.jwk), /expired/);
});

test('HS256 session tokens', () => {
  const t = signHS256({ sid: 's', exp: Math.floor(Date.now() / 1000) + 60 }, 'a'.repeat(32));
  assert.equal(verifyHS256(t, 'a'.repeat(32)).sid, 's');
  assert.throws(() => verifyHS256(t, 'b'.repeat(32)));
});

test('redirect_uri rules', () => {
  assert.deepEqual(validateRedirectUris(['http://localhost:3000/callback']), ['http://localhost:3000/callback']);
  assert.throws(() => validateRedirectUris(['http://shop.example/callback']), /https/);
  assert.throws(() => validateRedirectUris(['https://shop.example/cb#x']), /fragment/);
  assert.throws(() => validateRedirectUris([]));
});

test('rate limiter blocks after the limit and resets after the window', () => {
  const rl = new RateLimiter({ b: { limit: 2, windowMs: 1000 } });
  rl.check('b', 'ip', 0);
  rl.check('b', 'ip', 1);
  assert.throws(() => rl.check('b', 'ip', 2), (e) => e.status === 429);
  assert.doesNotThrow(() => rl.check('b', 'ip', 1001));
  assert.doesNotThrow(() => rl.check('b', 'other-ip', 2));
});

test('client IP: direct, X-Forwarded-For and Cloudflare modes', () => {
  const req = (headers) => ({ headers, socket: { remoteAddress: '127.0.0.1' } });
  const spoofed = { 'x-forwarded-for': '6.6.6.6, 203.0.113.9', 'cf-connecting-ip': '198.51.100.7' };
  assert.equal(clientIp(req(spoofed), false), '127.0.0.1');
  assert.equal(clientIp(req(spoofed), true), '6.6.6.6');
  // Sau Cloudflare: chỉ tin CF-Connecting-IP, bỏ qua X-Forwarded-For mà người dùng có thể tự gửi
  assert.equal(clientIp(req(spoofed), 'cloudflare'), '198.51.100.7');
  assert.equal(clientIp(req({ 'cf-connecting-ip': '2001:db8::1' }), 'cloudflare'), '2001:db8::1');
  assert.equal(clientIp(req({ 'cf-connecting-ip': '<script>' }), 'cloudflare'), '127.0.0.1');
  assert.equal(clientIp(req({}), 'cloudflare'), '127.0.0.1');
});
