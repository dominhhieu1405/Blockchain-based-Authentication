// JWT tối thiểu dùng thư viện crypto có sẵn của Node:
// - ES256 cho ID token / access token gửi cho website tích hợp (kiểm tra bằng JWKS công khai)
// - HS256 cho cookie phiên của BlockAuth Portal (chỉ máy chủ đọc)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const json64 = (obj) => b64u(JSON.stringify(obj));

function decode(token) {
  if (typeof token !== 'string') throw new Error('Token missing');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed token');
  const [h, p, s] = parts;
  return { header: JSON.parse(Buffer.from(h, 'base64url')), payload: JSON.parse(Buffer.from(p, 'base64url')), signingInput: `${h}.${p}`, signature: Buffer.from(s, 'base64url') };
}

function checkTimes(payload, now = Date.now()) {
  const sec = Math.floor(now / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= sec) throw new Error('Token expired');
  if (typeof payload.nbf === 'number' && payload.nbf > sec + 60) throw new Error('Token not yet valid');
}

// ---- HS256 ----------------------------------------------------------------
export function signHS256(payload, secret) {
  const input = `${json64({ alg: 'HS256', typ: 'JWT' })}.${json64(payload)}`;
  return `${input}.${b64u(crypto.createHmac('sha256', secret).update(input).digest())}`;
}

export function verifyHS256(token, secret) {
  const t = decode(token);
  if (t.header.alg !== 'HS256') throw new Error('Unexpected alg');
  const expected = crypto.createHmac('sha256', secret).update(t.signingInput).digest();
  if (t.signature.length !== expected.length || !crypto.timingSafeEqual(t.signature, expected)) throw new Error('Bad signature');
  checkTimes(t.payload);
  return t.payload;
}

// ---- ES256 ----------------------------------------------------------------
export class SigningKey {
  constructor(privateKey) {
    this.privateKey = privateKey;
    this.publicKey = crypto.createPublicKey(privateKey);
    const jwk = this.publicKey.export({ format: 'jwk' });
    // RFC 7638 thumbprint làm kid
    const thumb = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
    this.kid = b64u(crypto.createHash('sha256').update(thumb).digest());
    this.jwk = { ...jwk, kid: this.kid, alg: 'ES256', use: 'sig' };
  }

  /** Đọc khóa P-256 từ file PEM; nếu chưa có thì tạo mới (quyền 600). filePath rỗng = khóa tạm trong RAM. */
  static loadOrCreate(filePath) {
    if (filePath && fs.existsSync(filePath)) return new SigningKey(crypto.createPrivateKey(fs.readFileSync(filePath)));
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    if (filePath) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    }
    return new SigningKey(privateKey);
  }

  sign(payload) {
    const input = `${json64({ alg: 'ES256', typ: 'JWT', kid: this.kid })}.${json64(payload)}`;
    const sig = crypto.sign('sha256', Buffer.from(input), { key: this.privateKey, dsaEncoding: 'ieee-p1363' });
    return `${input}.${b64u(sig)}`;
  }

  verify(token, { issuer, audience } = {}) {
    return verifyES256(token, this.publicKey, { issuer, audience });
  }
}

/** Kiểm tra JWT ES256 bằng khóa công khai (KeyObject hoặc JWK). Website tích hợp có thể dùng lại hàm này. */
export function verifyES256(token, publicKey, { issuer, audience } = {}) {
  const t = decode(token);
  if (t.header.alg !== 'ES256') throw new Error('Unexpected alg');
  const key = publicKey instanceof crypto.KeyObject ? publicKey : crypto.createPublicKey({ key: publicKey, format: 'jwk' });
  if (!crypto.verify('sha256', Buffer.from(t.signingInput), { key, dsaEncoding: 'ieee-p1363' }, t.signature)) throw new Error('Bad signature');
  checkTimes(t.payload);
  if (issuer && t.payload.iss !== issuer) throw new Error('Wrong issuer');
  if (audience && t.payload.aud !== audience) throw new Error('Wrong audience');
  return t.payload;
}
