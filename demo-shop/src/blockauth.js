// Phía website tích hợp của "Đăng nhập bằng BlockAuth":
//   1. authorizeUrl(state)     -> chuyển người dùng sang BlockAuth
//   2. exchangeCode(code)      -> máy chủ cửa hàng đổi mã lấy token (kèm client_secret)
//   3. verifyIdToken(id_token) -> kiểm tra chữ ký ES256 bằng JWKS công khai, iss, aud, exp
// Chỉ dùng node:crypto, không cần thư viện ngoài.
import crypto from 'node:crypto';

export class LoginError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const JWKS_TTL_MS = 10 * 60 * 1000;
const CLOCK_SKEW_SEC = 60;

export class BlockAuthClient {
  constructor({ issuer, clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
    this.issuer = issuer.replace(/\/+$/, '');
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.redirectUri = redirectUri;
    this.fetch = fetchImpl;
    this.keys = null; // { at, byKid: Map }
  }

  authorizeUrl(state) {
    const q = new URLSearchParams({ response_type: 'code', client_id: this.clientId, redirect_uri: this.redirectUri, state });
    return `${this.issuer}/authorize?${q}`;
  }

  /** POST /api/oauth/token với client_secret_basic. Chỉ gọi từ máy chủ, không bao giờ từ trình duyệt. */
  async exchangeCode(code) {
    const basic = Buffer.from(`${encodeURIComponent(this.clientId)}:${encodeURIComponent(this.clientSecret)}`).toString('base64');
    let res;
    try {
      res = await this.fetch(`${this.issuer}/api/oauth/token`, {
        method: 'POST',
        headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      throw new LoginError('blockauth_unreachable', `Không kết nối được BlockAuth: ${e.message}`);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new LoginError(body.error || 'token_error', body.error_description || `BlockAuth trả về HTTP ${res.status}`);
    if (typeof body.id_token !== 'string') throw new LoginError('token_error', 'BlockAuth không trả về id_token.');
    return body;
  }

  async loadKeys(force = false) {
    if (!force && this.keys && Date.now() - this.keys.at < JWKS_TTL_MS) return this.keys.byKid;
    let res;
    try {
      res = await this.fetch(`${this.issuer}/.well-known/jwks.json`, { signal: AbortSignal.timeout(10_000) });
    } catch (e) {
      throw new LoginError('blockauth_unreachable', `Không tải được JWKS: ${e.message}`);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(body.keys)) throw new LoginError('jwks_error', 'JWKS không hợp lệ.');
    const byKid = new Map();
    for (const jwk of body.keys) {
      if (jwk.kty === 'EC' && jwk.crv === 'P-256' && jwk.kid) byKid.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
    }
    this.keys = { at: Date.now(), byKid };
    return byKid;
  }

  /** Kiểm tra ID token; trả về claims. Ném LoginError('invalid_token') nếu sai bất kỳ điều kiện nào. */
  async verifyIdToken(token, now = Date.now()) {
    const bad = (why) => new LoginError('invalid_token', `ID token không hợp lệ: ${why}.`);
    const parts = typeof token === 'string' ? token.split('.') : [];
    if (parts.length !== 3) throw bad('sai định dạng');
    let header, payload;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url'));
      payload = JSON.parse(Buffer.from(parts[1], 'base64url'));
    } catch {
      throw bad('không đọc được');
    }
    if (header.alg !== 'ES256') throw bad('thuật toán phải là ES256');
    let key = (await this.loadKeys()).get(header.kid);
    if (!key) key = (await this.loadKeys(true)).get(header.kid); // BlockAuth có thể vừa đổi khóa
    if (!key) throw bad('không tìm thấy khóa ký');
    const ok = crypto.verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(parts[2], 'base64url'));
    if (!ok) throw bad('sai chữ ký');
    const sec = Math.floor(now / 1000);
    if (payload.iss !== this.issuer) throw bad('sai issuer');
    if (payload.aud !== this.clientId) throw bad('token không dành cho cửa hàng này');
    if (typeof payload.exp !== 'number' || payload.exp <= sec) throw bad('đã hết hạn');
    if (typeof payload.iat === 'number' && payload.iat > sec + CLOCK_SKEW_SEC) throw bad('thời điểm cấp ở tương lai');
    if (typeof payload.sub !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(payload.sub)) throw bad('thiếu địa chỉ ví');
    return payload;
  }
}
