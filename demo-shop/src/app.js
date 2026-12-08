// Demo Shop: website mẫu dùng "Đăng nhập bằng BlockAuth".
//   GET  /          trang chủ, danh mục sản phẩm
//   GET  /login     tạo state, chuyển sang BlockAuth /authorize
//   GET  /callback  kiểm tra state, đổi mã lấy token, kiểm tra ID token, tạo phiên
//   GET  /account   thông tin ví và vai trò (cần đăng nhập)
//   GET  /admin     chỉ vai trò ADMIN trong ứng dụng này
//   POST /logout    xóa phiên
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { BlockAuthClient, LoginError } from './blockauth.js';
import * as view from './views.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CSS = fs.readFileSync(path.join(here, '..', 'public', 'shop.css'));

// Tên cookie khác "ba_session" của BlockAuth vì trên localhost các cổng dùng chung cookie.
export const SESSION_COOKIE = 'shop_session';
export const STATE_COOKIE = 'shop_oauth_state';

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  // same-origin: không gửi Referer (chứa ?code=) sang trang khác, nhưng form của cửa hàng vẫn có Origin thật.
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

const b64u = (v) => Buffer.from(v).toString('base64url');

/** Cookie phiên ký HMAC-SHA256 (stateless): payload.signature */
export function signSession(payload, secret) {
  const body = b64u(JSON.stringify(payload));
  return `${body}.${b64u(crypto.createHmac('sha256', secret).update(body).digest())}`;
}

export function readSession(value, secret, now = Date.now()) {
  if (typeof value !== 'string' || !value.includes('.')) return null;
  const [body, sig] = value.split('.');
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  const given = Buffer.from(sig || '', 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url'));
    return payload.exp * 1000 > now ? payload : null;
  } catch {
    return null;
  }
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    try { out[part.slice(0, i).trim()] = decodeURIComponent(raw); } catch { out[part.slice(0, i).trim()] = raw; }
  }
  return out;
}

function cookie(name, value, { maxAgeSec, secure }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/** Yêu cầu đến từ chính trang của cửa hàng (chống CSRF). Trình duyệt có thể gửi Origin "null" khi chính sách referrer chặt. */
export function isSameOrigin(headers, origin) {
  const site = headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  const o = headers.origin;
  if (o && o !== 'null' && o !== origin) return false;
  return Boolean(site === 'same-origin' || o === origin);
}

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export function createShop({ config, fetchImpl = fetch }) {
  const client = new BlockAuthClient({
    issuer: config.blockauthUrl, clientId: config.clientId, clientSecret: config.clientSecret,
    redirectUri: config.redirectUri, fetchImpl,
  });
  const configured = Boolean(config.clientId && config.clientSecret);
  const cookieOpts = { secure: config.secureCookies };

  function send(res, status, html, headers = {}) {
    res.writeHead(status, { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(html);
  }
  const redirect = (res, location, headers = {}) => {
    res.writeHead(302, { ...HEADERS, Location: location, 'Cache-Control': 'no-store', ...headers });
    res.end();
  };

  async function handle(req, res) {
    const url = new URL(req.url, config.origin);
    const cookies = parseCookies(req.headers.cookie);
    const user = readSession(cookies[SESSION_COOKIE], config.sessionSecret);
    const ctx = { user, blockauthUrl: config.blockauthUrl, configured };

    if (req.method === 'GET' && url.pathname === '/shop.css') {
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
      return res.end(CSS);
    }
    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, view.home(ctx));

    if (req.method === 'GET' && url.pathname === '/login') {
      if (!configured) return send(res, 503, view.setup(ctx));
      // state ngẫu nhiên chống CSRF ở bước callback; lưu trong cookie HttpOnly 10 phút.
      const state = crypto.randomBytes(24).toString('base64url');
      return redirect(res, client.authorizeUrl(state), { 'Set-Cookie': cookie(STATE_COOKIE, state, { ...cookieOpts, maxAgeSec: 600 }) });
    }

    if (req.method === 'GET' && url.pathname === '/callback') {
      const clearState = cookie(STATE_COOKIE, '', { ...cookieOpts, maxAgeSec: 0 });
      const fail = (status, code, message) => send(res, status, view.loginError({ ...ctx, code, message }), { 'Set-Cookie': clearState });
      if (url.searchParams.get('error')) {
        return fail(400, url.searchParams.get('error'), url.searchParams.get('error_description') || 'BlockAuth từ chối yêu cầu đăng nhập.');
      }
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const expected = cookies[STATE_COOKIE];
      if (!code || !state || !expected || !safeEqual(state, expected)) {
        return fail(400, 'invalid_state', 'Phiên đăng nhập không khớp hoặc đã hết hạn. Hãy đăng nhập lại từ cửa hàng.');
      }
      try {
        const tokens = await client.exchangeCode(code);
        const claims = await client.verifyIdToken(tokens.id_token);
        const session = {
          sub: claims.sub, role: claims.role || 'USER', chain_id: claims.chain_id, auth_time: claims.auth_time,
          exp: Math.floor(Date.now() / 1000) + config.sessionTtlSec,
        };
        return redirect(res, '/account', {
          'Set-Cookie': [clearState, cookie(SESSION_COOKIE, signSession(session, config.sessionSecret), { ...cookieOpts, maxAgeSec: config.sessionTtlSec })],
        });
      } catch (e) {
        if (!(e instanceof LoginError)) throw e;
        return fail(e.code === 'blockauth_unreachable' ? 502 : 400, e.code, e.message);
      }
    }

    if (req.method === 'GET' && url.pathname === '/account') {
      if (!user) return redirect(res, '/');
      return send(res, 200, view.account(ctx));
    }

    if (req.method === 'GET' && url.pathname === '/admin') {
      if (!user) return redirect(res, '/');
      if (user.role !== 'ADMIN') return send(res, 403, view.forbidden(ctx));
      return send(res, 200, view.admin(ctx));
    }

    if (req.method === 'POST' && url.pathname === '/logout') {
      // Chỉ nhận form gửi từ chính cửa hàng (chống CSRF đăng xuất).
      if (!isSameOrigin(req.headers, config.origin)) return send(res, 403, view.notFound(ctx));
      return redirect(res, '/', { 'Set-Cookie': cookie(SESSION_COOKIE, '', { ...cookieOpts, maxAgeSec: 0 }) });
    }

    return send(res, 404, view.notFound(ctx));
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error('[demo-shop] unexpected error:', err);
      if (!res.headersSent) send(res, 500, view.loginError({ code: 'server_error', message: 'Lỗi máy chủ cửa hàng.' }));
      else res.end();
    });
  });
}
