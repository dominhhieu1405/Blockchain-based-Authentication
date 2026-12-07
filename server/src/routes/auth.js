// Đăng nhập bằng ví: cấp nonce, xác minh chữ ký SIWE, đăng xuất.
// Nếu yêu cầu đến từ luồng /authorize (có client_id) thì cấp mã ủy quyền và trả redirect_url.
import { randomToken, randomAlnum, sha256 } from '../db.js';
import { recoverPersonalSignAddress, appIdFor } from '../eth.js';
import { parseSiweMessage, validateSiweFields, SiweError } from '../siwe.js';
import { HttpError, cookie } from '../http.js';
import { signHS256 } from '../jwt.js';
import { validateAuthorizeRequest, buildRedirect } from './oauth.js';

export const SESSION_COOKIE = 'ba_session';

export function authRoutes(ctx) {
  const { config, store, registry } = ctx;

  /** GET /api/auth/nonce -> { nonce } */
  async function nonce(req, res, { ip, now }) {
    ctx.limiter.check('nonce', ip, now);
    const value = randomAlnum(24);
    store.createNonce(value, now, config.nonceTtlMs);
    return { nonce: value, expires_in: config.nonceTtlMs / 1000 };
  }

  /** POST /api/auth/verify { message, signature, client_id?, redirect_uri?, state? } */
  async function verify(req, res, { body, ip, now }) {
    ctx.limiter.check('verify', ip, now);
    const { message, signature } = body;

    // 1. Kiểm tra trước tham số OAuth (nếu có) để không ký nhầm cho ứng dụng không hợp lệ.
    const oauth = body.client_id !== undefined
      ? validateAuthorizeRequest(store, { client_id: body.client_id, redirect_uri: body.redirect_uri, state: body.state })
      : null;

    // 2. Phân tích thông điệp và các ràng buộc tên miền / chain / thời gian.
    let fields;
    try {
      fields = parseSiweMessage(message);
      validateSiweFields(fields, { host: config.host, origin: config.origin, chainId: config.chainId, now, clockSkewMs: config.clockSkewMs, maxAgeMs: config.nonceTtlMs });
    } catch (e) {
      if (e instanceof SiweError) throw new HttpError(400, e.code, e.message);
      throw e;
    }

    // 3. Nonce chỉ dùng được một lần (đánh dấu trước khi kiểm chữ ký để chặn thử nhiều chữ ký).
    if (!store.consumeNonce(fields.nonce, now)) {
      throw new HttpError(400, 'INVALID_NONCE', 'This sign-in challenge was already used or has expired. Request a new one.');
    }

    // 4. Khôi phục địa chỉ từ chữ ký và so với địa chỉ trong thông điệp.
    let signer;
    try {
      signer = recoverPersonalSignAddress(message, signature);
    } catch {
      throw new HttpError(400, 'INVALID_SIGNATURE', 'The signature is malformed.');
    }
    const address = fields.address;
    const log = (result) => store.logLogin({ address, clientId: oauth?.client.client_id, result, ip, userAgent: req.headers['user-agent'], now });
    if (signer.toLowerCase() !== address.toLowerCase()) {
      log('INVALID_SIGNATURE');
      throw new HttpError(401, 'INVALID_SIGNATURE', 'The signature does not match the wallet address.');
    }

    // 5. Kiểm tra danh tính trên smart contract (lệnh đọc, không tốn gas).
    const identity = await registry.identity(address);
    if (!identity.registered) {
      log('IDENTITY_NOT_REGISTERED');
      throw new HttpError(403, 'IDENTITY_NOT_REGISTERED', 'Register this wallet identity once, then sign in again.');
    }
    if (!identity.active) {
      log('IDENTITY_DISABLED');
      throw new HttpError(403, 'IDENTITY_DISABLED', 'This wallet identity has been disabled by an administrator.');
    }

    let role = null;
    if (oauth) {
      const appId = appIdFor(oauth.client.client_id);
      registry.remember?.(appId, oauth.client.client_id);
      if (!(await registry.canLogin(appId, address))) {
        log('APP_ACCESS_DENIED');
        throw new HttpError(403, 'APP_ACCESS_DENIED', 'This wallet is not allowed to sign in to this application.');
      }
      role = await registry.appRole(appId, address);
    }

    // 6. Tạo phiên Portal (cookie HttpOnly) và ghi nhật ký.
    const sid = randomToken(24);
    store.createSession({ id: sid, address, now, ttl: config.sessionTtlMs });
    store.touchUser(address, now);
    log('SUCCESS');
    const token = signHS256({ sid, sub: address, exp: Math.floor((now + config.sessionTtlMs) / 1000) }, config.sessionSecret);
    res.setHeader('Set-Cookie', cookie(SESSION_COOKIE, token, { maxAgeSec: config.sessionTtlMs / 1000, secure: config.secureCookies }));

    if (!oauth) return { address };

    // 7. Luồng OAuth: tạo mã ủy quyền dùng một lần, trả về địa chỉ chuyển hướng.
    const code = randomToken(32);
    store.createAuthCode({
      codeHash: sha256(code), clientId: oauth.client.client_id, address, redirectUri: oauth.redirect_uri,
      role, authTime: Math.floor(now / 1000), now, ttl: config.codeTtlMs,
    });
    return { address, role, redirect_url: buildRedirect(oauth.redirect_uri, { code, state: oauth.state }) };
  }

  /** POST /api/auth/logout */
  async function logout(req, res, { session, now }) {
    if (session) store.revokeSession(session.id, now);
    res.setHeader('Set-Cookie', cookie(SESSION_COOKIE, '', { maxAgeSec: 0, secure: config.secureCookies }));
    return { ok: true };
  }

  return [
    ['GET', '/api/auth/nonce', nonce],
    ['POST', '/api/auth/verify', verify, { sameOrigin: true }],
    ['POST', '/api/auth/logout', logout, { sameOrigin: true }],
  ];
}
