// Tiện ích HTTP dùng chung: lỗi có mã, đọc body, cookie, giới hạn tần suất, header bảo mật.

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer', // không để lộ ?code= qua header Referer
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

export function sendJson(res, status, body, headers = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(data),
    ...headers,
  });
  res.end(data);
}

export function sendHtml(res, status, html, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(html);
}

export const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const MAX_BODY = 64 * 1024;

/** Đọc body JSON hoặc x-www-form-urlencoded (tối đa 64 KB). */
export async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  const type = req.headers['content-type'] || '';
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw));
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be a JSON object.');
  }
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    // Cookie của trang khác cùng host (localhost dùng chung cookie giữa các cổng) có thể không mã hóa đúng.
    try { out[part.slice(0, i).trim()] = decodeURIComponent(raw); } catch { out[part.slice(0, i).trim()] = raw; }
  }
  return out;
}

export function cookie(name, value, { maxAgeSec, secure }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

const IP_LIKE = /^[0-9a-fA-F:.]{2,45}$/;

export function clientIp(req, trustProxy) {
  if (trustProxy === 'cloudflare') {
    // Cloudflare ghi đè header này bằng IP thật của người dùng; X-Forwarded-For thì chỉ được nối thêm nên có thể bị giả.
    const cf = String(req.headers['cf-connecting-ip'] || '').trim();
    if (IP_LIKE.test(cf)) return cf;
  } else if (trustProxy) {
    const fwd = req.headers['x-forwarded-for'];
    if (fwd) return String(fwd).split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

/** Giới hạn số yêu cầu theo IP trong một cửa sổ thời gian cố định. */
export class RateLimiter {
  constructor(rules) {
    this.rules = rules; // { bucket: { limit, windowMs } }
    this.hits = new Map();
  }

  check(bucket, key, now = Date.now()) {
    const rule = this.rules[bucket];
    if (!rule) return;
    const id = `${bucket}:${key}`;
    let entry = this.hits.get(id);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + rule.windowMs };
      this.hits.set(id, entry);
    }
    entry.count += 1;
    if (entry.count > rule.limit) {
      const retry = Math.ceil((entry.resetAt - now) / 1000);
      throw new HttpError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.', { headers: { 'Retry-After': String(retry) } });
    }
    if (this.hits.size > 10000) for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}
