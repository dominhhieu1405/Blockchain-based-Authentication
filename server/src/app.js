// Ghép các thành phần: router, phiên đăng nhập, kiểm tra Origin, phục vụ giao diện tĩnh.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { HttpError, SECURITY_HEADERS, sendJson, readBody, parseCookies, clientIp, RateLimiter } from './http.js';
import { verifyHS256 } from './jwt.js';
import { RegistryUnavailableError } from './registry.js';
import { authRoutes, SESSION_COOKIE } from './routes/auth.js';
import { oauthRoutes } from './routes/oauth.js';
import { portalRoutes } from './routes/portal.js';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

export const DEFAULT_LIMITS = {
  nonce: { limit: 30, windowMs: 60_000 },
  verify: { limit: 20, windowMs: 60_000 },
  token: { limit: 60, windowMs: 60_000 },
};

export function createApp({ config, store, registry, signingKey, limits = DEFAULT_LIMITS, now = () => Date.now() }) {
  const ctx = { config, store, registry, signingKey, limiter: new RateLimiter(limits) };

  ctx.serveIndex = (res) => serveFile(res, path.join(config.staticDir, 'index.html'));

  const routes = [...authRoutes(ctx), ...oauthRoutes(ctx), ...portalRoutes(ctx)].map(([method, pattern, handler, opts = {}]) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    return { method, re, keys, handler, opts };
  });

  function loadSession(req, t) {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token) return null;
    try {
      const claims = verifyHS256(token, config.sessionSecret);
      const row = store.getActiveSession(claims.sid, t);
      return row ? { id: row.id, address: row.address } : null;
    } catch {
      return null;
    }
  }

  function serveFile(res, file) {
    fs.readFile(file, (err, data) => {
      if (err) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Not found.' });
      const ext = path.extname(file);
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
      });
      res.end(data);
    });
  }

  function serveStatic(res, pathname) {
    if (pathname === '/config.js') {
      const publicConfig = { chainId: config.chainId, registry: config.registryAddress, shopUrl: config.shopUrl || '' };
      res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('export const config = ' + JSON.stringify(publicConfig) + ';');
    }
    if (pathname === '/' || pathname === '/login') return ctx.serveIndex(res);
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch { return sendJson(res, 400, { code: 'BAD_PATH', message: 'Bad path.' }); }
    const file = path.normalize(path.join(config.staticDir, decoded));
    if (!file.startsWith(config.staticDir + path.sep)) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Not found.' });
    serveFile(res, file);
  }

  async function handle(req, res) {
    const t = now();
    const url = new URL(req.url, config.origin);
    const route = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
    if (!route) {
      if (url.pathname.startsWith('/api/')) throw new HttpError(404, 'NOT_FOUND', 'Unknown API endpoint.');
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
      return serveStatic(res, url.pathname);
    }
    // Chống CSRF: các API dùng cookie và thay đổi trạng thái chỉ nhận yêu cầu từ chính origin của BlockAuth.
    if (route.opts.sameOrigin && req.headers.origin !== config.origin) {
      throw new HttpError(403, 'BAD_ORIGIN', 'Requests must come from the BlockAuth portal.');
    }
    const m = route.re.exec(url.pathname);
    const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
    const result = await route.handler(req, res, {
      url, params, body, now: t, ip: clientIp(req, config.trustProxy), session: loadSession(req, t),
    });
    if (!route.opts.raw && !res.headersSent) sendJson(res, res.statusCode && res.statusCode !== 200 ? res.statusCode : 200, result);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (res.headersSent) return res.end();
      if (err instanceof RegistryUnavailableError) {
        return sendJson(res, 503, { code: err.code, message: 'The blockchain registry is unavailable. Try again shortly.' });
      }
      if (err instanceof HttpError) {
        const headers = err.extra.headers || {};
        if (err.extra.oauth) return sendJson(res, err.status, { error: err.code, error_description: err.message }, headers);
        return sendJson(res, err.status, { code: err.code, message: err.message }, headers);
      }
      console.error('[server] unexpected error:', err);
      sendJson(res, 500, { code: 'INTERNAL_ERROR', message: 'Unexpected server error.' });
    });
  });

  const purge = setInterval(() => store.purgeExpired(now()), 10 * 60 * 1000);
  purge.unref();
  server.on('close', () => clearInterval(purge));
  return server;
}
