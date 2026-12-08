import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Đọc cấu hình từ biến môi trường (xem .env.example). */
export function loadConfig(env = process.env) {
  const port = Number(env.PORT || 3001);
  const origin = (env.PUBLIC_ORIGIN || `http://localhost:${port}`).replace(/\/+$/, '');
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('PUBLIC_ORIGIN must be http(s)');

  let sessionSecret = env.SESSION_SECRET || '';
  if (sessionSecret.length < 32) {
    if (env.NODE_ENV === 'production') throw new Error('SESSION_SECRET must be at least 32 characters in production');
    sessionSecret = crypto.randomBytes(48).toString('base64url');
    if (env.NODE_ENV !== 'test') {
      console.warn('[config] SESSION_SECRET is missing: using a random secret, sessions reset on restart.');
    }
  }

  const shopUrl = (env.SHOP_URL || '').replace(/\/+$/, '');
  if (shopUrl && !/^https?:\/\//.test(shopUrl)) throw new Error('SHOP_URL must be http(s)');

  return {
    port,
    bindAddress: env.BIND_ADDRESS || undefined, // ví dụ 127.0.0.1 khi chạy sau reverse proxy
    shopUrl,
    origin: url.origin,
    host: url.host,
    secureCookies: url.protocol === 'https:',
    chainId: Number(env.CHAIN_ID || 11155111),
    rpcUrl: env.RPC_URL || '',
    registryAddress: env.REGISTRY_ADDRESS || '',
    registryCacheMs: Number(env.REGISTRY_CACHE_MS ?? 5000),
    adminAddresses: (env.ADMIN_ADDRESSES || '')
      .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    sessionSecret,
    dbPath: env.DATABASE_PATH || path.resolve(here, '../data/blockauth.db'),
    signingKeyPath: env.SIGNING_KEY_PATH ?? path.resolve(here, '../data/signing-key.pem'),
    staticDir: path.resolve(env.STATIC_DIR || path.resolve(here, '../../dist')),
    // 0 = dùng IP kết nối; 1 = X-Forwarded-For (reverse proxy tin cậy, ví dụ Caddy/Nginx);
    // cloudflare = header CF-Connecting-IP (chỉ an toàn khi firewall chỉ cho IP của Cloudflare vào).
    trustProxy: env.TRUST_PROXY === 'cloudflare' ? 'cloudflare' : env.TRUST_PROXY === '1',
    nonceTtlMs: 5 * 60 * 1000,
    codeTtlMs: 60 * 1000,
    sessionTtlMs: 60 * 60 * 1000,
    tokenTtlSec: 60 * 60,
    clockSkewMs: 60 * 1000,
  };
}
