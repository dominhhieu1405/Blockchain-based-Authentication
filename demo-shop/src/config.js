import crypto from 'node:crypto';

/** Đọc cấu hình Demo Shop từ biến môi trường (xem .env.example). */
export function loadConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  const origin = new URL(env.PUBLIC_ORIGIN || `http://localhost:${port}`).origin;
  const blockauthUrl = new URL(env.BLOCKAUTH_URL || 'http://localhost:3001').origin;
  let sessionSecret = env.SESSION_SECRET || '';
  if (sessionSecret.length < 32) {
    if (env.NODE_ENV === 'production') throw new Error('SESSION_SECRET must be at least 32 characters in production');
    sessionSecret = crypto.randomBytes(48).toString('base64url');
    if (env.NODE_ENV !== 'test') console.warn('[demo-shop] SESSION_SECRET is missing: using a random secret, sessions reset on restart.');
  }
  return {
    port,
    bindAddress: env.BIND_ADDRESS || undefined,
    origin,
    redirectUri: `${origin}/callback`,
    blockauthUrl,
    clientId: env.CLIENT_ID || '',
    clientSecret: env.CLIENT_SECRET || '',
    sessionSecret,
    secureCookies: origin.startsWith('https:'),
    sessionTtlSec: 60 * 60,
  };
}
