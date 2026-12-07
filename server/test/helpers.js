// Tiện ích cho kiểm thử: khởi động server trên cổng ngẫu nhiên, ví giả lập, ký SIWE như giao diện thật.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { OfflineRegistry } from '../src/registry.js';
import { SigningKey } from '../src/jwt.js';
import { createApp } from '../src/app.js';
import { hashPersonalMessage, toChecksumAddress, toHex } from '../src/eth.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function makeWallet(secretHex) {
  const sk = secretHex ? Uint8Array.from(Buffer.from(secretHex.replace(/^0x/, ''), 'hex')) : secp256k1.utils.randomSecretKey();
  const pub = secp256k1.getPublicKey(sk, false);
  const address = toChecksumAddress('0x' + toHex(keccak_256(pub.subarray(1))).slice(-40));
  return {
    address,
    /** personal_sign: trả về chữ ký r||s||v dạng hex, v = 27/28 giống MetaMask */
    sign(message) {
      const sig = secp256k1.sign(hashPersonalMessage(message), sk, { prehash: false, format: 'recovered' });
      return '0x' + toHex(sig.subarray(1)) + (27 + sig[0]).toString(16);
    },
  };
}

/** Tạo thông điệp đúng như dist/api.js của BlockAuth Portal. */
export function siweMessage({ host, origin, pathname = '/', address, chainId, nonce, issuedAt, expiresInMs = 300000 }) {
  const now = issuedAt ?? Date.now();
  return `${host} wants you to sign in with your Ethereum account:\n${address}\n\nSign in to BlockAuth.\n\nURI: ${origin}${pathname}\nVersion: 1\nChain ID: ${chainId}\nNonce: ${nonce}\nIssued At: ${new Date(now).toISOString()}\nExpiration Time: ${new Date(now + expiresInMs).toISOString()}`;
}

export async function startServer({ admins = [], registry: makeRegistry, limits, env = {} } = {}) {
  const clock = { now: Date.now() };
  const listen = async (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));
  // Lấy cổng trước để PUBLIC_ORIGIN khớp với host mà "trình duyệt" dùng.
  const probe = (await import('node:http')).createServer();
  const port = await listen(probe);
  await new Promise((r) => probe.close(r));

  const config = loadConfig({
    NODE_ENV: 'test', PORT: String(port), PUBLIC_ORIGIN: `http://127.0.0.1:${port}`, CHAIN_ID: '11155111',
    DATABASE_PATH: ':memory:', SIGNING_KEY_PATH: '', STATIC_DIR: path.resolve(here, '../../dist'), ...env,
  });
  const store = openDatabase(':memory:');
  const registry = makeRegistry ? makeRegistry({ config, store }) : new OfflineRegistry({ store, adminAddresses: admins.map((w) => w.address) });
  const signingKey = SigningKey.loadOrCreate('');
  const server = createApp({ config, store, registry, signingKey, limits, now: () => clock.now });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));

  const base = config.origin;
  /** fetch có Origin của Portal và cookie jar đơn giản */
  function client() {
    let cookieJar = '';
    async function call(pathname, { method, body, headers = {}, origin = base, form } = {}) {
      const h = { ...headers };
      if (origin) h.origin = origin;
      if (cookieJar) h.cookie = cookieJar;
      let payload;
      if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(form).toString(); }
      else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
      const res = await fetch(base + pathname, { method: method || (payload ? 'POST' : 'GET'), headers: h, body: payload, redirect: 'manual' });
      const set = res.headers.get('set-cookie');
      if (set) cookieJar = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
      const type = res.headers.get('content-type') || '';
      const data = type.includes('json') ? await res.json() : await res.text();
      return { status: res.status, data, headers: res.headers };
    }
    /** Đăng nhập đầy đủ: lấy nonce -> ký -> verify */
    async function login(wallet, extra = {}, msgOpts = {}) {
      const { data } = await call('/api/auth/nonce');
      const message = siweMessage({ host: config.host, origin: base, address: wallet.address, chainId: config.chainId, nonce: data.nonce, issuedAt: clock.now, ...msgOpts });
      return call('/api/auth/verify', { body: { message, signature: wallet.sign(message), ...extra } });
    }
    return { call, login };
  }

  return {
    config, store, registry, signingKey, clock, base, client,
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => { store.close(); r(); }); }),
  };
}
