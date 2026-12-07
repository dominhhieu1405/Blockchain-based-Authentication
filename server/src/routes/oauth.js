// Luồng OAuth 2.0 Authorization Code cho website tích hợp ("Login with BlockAuth").
//   GET  /authorize                 -> kiểm tra client_id, redirect_uri, state rồi hiện trang ký ví
//   POST /api/oauth/token           -> website đổi code + client_secret lấy ID token (JWT ES256)
//   GET  /api/oauth/userinfo        -> thông tin ví từ access token
//   GET  /.well-known/jwks.json     -> khóa công khai để website kiểm tra chữ ký token
//   GET  /.well-known/openid-configuration
import crypto from 'node:crypto';
import { sha256 } from '../db.js';
import { HttpError, sendHtml, escapeHtml } from '../http.js';
import { appIdFor } from '../eth.js';

/** Kiểm tra tham số của một yêu cầu ủy quyền. Ném HttpError nếu không hợp lệ. */
export function validateAuthorizeRequest(store, { client_id, redirect_uri, state, response_type }) {
  if (typeof client_id !== 'string' || !client_id) throw new HttpError(400, 'INVALID_CLIENT', 'Missing client_id.');
  const client = store.getClient(client_id);
  if (!client) throw new HttpError(400, 'INVALID_CLIENT', 'Unknown application.');
  if (client.status !== 'ACTIVE') throw new HttpError(403, 'APP_DISABLED', 'This application has been disabled.');
  if (typeof redirect_uri !== 'string' || !client.redirect_uris.includes(redirect_uri)) {
    throw new HttpError(400, 'INVALID_REDIRECT_URI', 'redirect_uri is not registered for this application.');
  }
  if (typeof state !== 'string' || state.length < 8 || state.length > 512) {
    throw new HttpError(400, 'INVALID_STATE', 'A random state value (8-512 characters) is required.');
  }
  if (response_type !== undefined && response_type !== 'code') {
    throw new HttpError(400, 'UNSUPPORTED_RESPONSE_TYPE', 'Only response_type=code is supported.');
  }
  return { client, redirect_uri, state };
}

export function buildRedirect(redirectUri, params) {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

const oauthError = (status, error, description) => new HttpError(status, error, description, { oauth: true });

function authenticateClient(store, req, body) {
  let clientId = body.client_id;
  let secret = body.client_secret;
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Basic ')) {
    const decoded = Buffer.from(auth.slice(6), 'base64').toString('utf8');
    const i = decoded.indexOf(':');
    if (i > 0) {
      clientId = decodeURIComponent(decoded.slice(0, i));
      secret = decodeURIComponent(decoded.slice(i + 1));
    }
  }
  if (typeof clientId !== 'string' || typeof secret !== 'string') throw oauthError(401, 'invalid_client', 'Client authentication failed.');
  const client = store.getClient(clientId);
  const given = Buffer.from(sha256(secret), 'hex');
  const expected = Buffer.from(client ? client.secret_hash : sha256('x'), 'hex');
  if (!client || !crypto.timingSafeEqual(given, expected)) throw oauthError(401, 'invalid_client', 'Client authentication failed.');
  if (client.status !== 'ACTIVE') throw oauthError(401, 'invalid_client', 'This application has been disabled.');
  return client;
}

export function oauthRoutes(ctx) {
  const { config, store, registry, signingKey } = ctx;

  /** GET /authorize: chỉ hiện trang ký ví khi client_id + redirect_uri + state hợp lệ (không bao giờ chuyển hướng tới địa chỉ chưa kiểm tra). */
  async function authorize(req, res, { url }) {
    const p = Object.fromEntries(url.searchParams);
    try {
      validateAuthorizeRequest(store, p);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      sendHtml(res, e.status, `<!doctype html><html lang="vi"><meta charset="utf-8"><title>BlockAuth · Lỗi ủy quyền</title>
<main>
<h1>Không thể tiếp tục đăng nhập</h1><p>${escapeHtml(({INVALID_CLIENT:"Ứng dụng chưa được đăng ký.",APP_DISABLED:"Ứng dụng đang bị khóa.",INVALID_REDIRECT_URI:"Địa chỉ nhận kết quả chưa được đăng ký.",INVALID_STATE:"Thông tin phiên đăng nhập không hợp lệ.",UNSUPPORTED_RESPONSE_TYPE:"Loại yêu cầu chưa được hỗ trợ."})[e.code] || "Yêu cầu đăng nhập không hợp lệ.")}</p><p><code>${escapeHtml(e.code)}</code></p>
<p>Quay lại cửa hàng để bắt đầu phiên mới.</p></main></html>`);
      return;
    }
    return ctx.serveIndex(res);
  }

  /** POST /api/oauth/token (gọi từ máy chủ của website, không gọi từ trình duyệt) */
  async function token(req, res, { body, ip, now }) {
    ctx.limiter.check('token', ip, now);
    if (body.grant_type !== 'authorization_code') throw oauthError(400, 'unsupported_grant_type', 'Only authorization_code is supported.');
    const client = authenticateClient(store, req, body);
    if (typeof body.code !== 'string' || typeof body.redirect_uri !== 'string') throw oauthError(400, 'invalid_request', 'code and redirect_uri are required.');

    const codeHash = sha256(body.code);
    const row = store.getAuthCode(codeHash);
    if (!row || row.client_id !== client.client_id || row.redirect_uri !== body.redirect_uri) {
      throw oauthError(400, 'invalid_grant', 'The authorization code is invalid.');
    }
    if (!store.consumeAuthCode(codeHash, now)) throw oauthError(400, 'invalid_grant', 'The authorization code was already used or has expired.');

    // Kiểm tra lại trên chuỗi: ví có thể vừa bị khóa trong lúc chờ đổi mã.
    if (!(await registry.canLogin(appIdFor(client.client_id), row.address))) {
      throw oauthError(400, 'invalid_grant', 'This wallet can no longer sign in to this application.');
    }

    const iat = Math.floor(now / 1000);
    const exp = iat + config.tokenTtlSec;
    const common = { iss: config.origin, sub: row.address, aud: client.client_id, iat, exp };
    const idToken = signingKey.sign({ ...common, auth_time: row.auth_time, wallet_address: row.address, chain_id: config.chainId, role: row.role });
    const accessToken = signingKey.sign({ ...common, typ: 'at', scope: 'openid', role: row.role, jti: crypto.randomUUID() });
    return { token_type: 'Bearer', access_token: accessToken, id_token: idToken, expires_in: config.tokenTtlSec, scope: 'openid' };
  }

  /** GET /api/oauth/userinfo (Authorization: Bearer <access_token>) */
  async function userinfo(req) {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) throw oauthError(401, 'invalid_token', 'Missing bearer token.');
    let claims;
    try {
      claims = signingKey.verify(auth.slice(7), { issuer: config.origin });
    } catch {
      throw oauthError(401, 'invalid_token', 'The access token is invalid or expired.');
    }
    if (claims.typ !== 'at') throw oauthError(401, 'invalid_token', 'Not an access token.');
    return { sub: claims.sub, wallet_address: claims.sub, role: claims.role, chain_id: config.chainId };
  }

  const jwks = async () => ({ keys: [signingKey.jwk] });
  const discovery = async () => ({
    issuer: config.origin,
    authorization_endpoint: `${config.origin}/authorize`,
    token_endpoint: `${config.origin}/api/oauth/token`,
    userinfo_endpoint: `${config.origin}/api/oauth/userinfo`,
    jwks_uri: `${config.origin}/.well-known/jwks.json`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['ES256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
    claims_supported: ['sub', 'wallet_address', 'role', 'chain_id', 'auth_time'],
  });

  return [
    ['GET', '/authorize', authorize, { raw: true }],
    ['POST', '/api/oauth/token', token],
    ['GET', '/api/oauth/userinfo', userinfo],
    ['GET', '/.well-known/jwks.json', jwks],
    ['GET', '/.well-known/openid-configuration', discovery],
  ];
}
