// Lớp truy cập dữ liệu (SQLite có sẵn trong Node >= 22.13, module node:sqlite).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const schema = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql'), 'utf8');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** Chuỗi chữ-số ngẫu nhiên không lệch phân bố (dùng cho nonce SIWE, yêu cầu [a-zA-Z0-9]{8,}). */
export function randomAlnum(length = 24) {
  let out = '';
  while (out.length < length) {
    for (const b of crypto.randomBytes(length)) if (b < 248 && out.length < length) out += ALNUM[b % 62];
  }
  return out;
}

export function openDatabase(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(schema);
  return createStore(db);
}

function createStore(db) {
  const q = (sql) => db.prepare(sql);
  const parseClient = (row) => row && { ...row, redirect_uris: JSON.parse(row.redirect_uris) };

  return {
    db,
    close: () => db.close(),

    // ---- nonce ----
    createNonce(nonce, now, ttl) {
      q('INSERT INTO nonces (nonce, created_at, expires_at) VALUES (?, ?, ?)').run(nonce, now, now + ttl);
    },
    /** Đánh dấu nonce đã dùng. Trả về true chỉ khi nonce tồn tại, chưa dùng, chưa hết hạn (atomic). */
    consumeNonce(nonce, now) {
      return q('UPDATE nonces SET used_at = ? WHERE nonce = ? AND used_at IS NULL AND expires_at > ?').run(now, nonce, now).changes === 1;
    },

    // ---- client (ứng dụng tích hợp) ----
    createClient({ clientId, name, secretHash, redirectUris, now }) {
      q('INSERT INTO clients (client_id, name, secret_hash, redirect_uris, status, created_at, updated_at) VALUES (?, ?, ?, ?, \'ACTIVE\', ?, ?)')
        .run(clientId, name, secretHash, JSON.stringify(redirectUris), now, now);
    },
    getClient: (clientId) => parseClient(q('SELECT * FROM clients WHERE client_id = ?').get(clientId)),
    listClients: () => q('SELECT * FROM clients ORDER BY created_at DESC').all().map(parseClient),
    updateClient(clientId, { name, redirectUris, status }, now) {
      const c = parseClient(q('SELECT * FROM clients WHERE client_id = ?').get(clientId));
      if (!c) return null;
      q('UPDATE clients SET name = ?, redirect_uris = ?, status = ?, updated_at = ? WHERE client_id = ?')
        .run(name ?? c.name, JSON.stringify(redirectUris ?? c.redirect_uris), status ?? c.status, now, clientId);
      return parseClient(q('SELECT * FROM clients WHERE client_id = ?').get(clientId));
    },
    setClientSecret(clientId, secretHash, now) {
      return q('UPDATE clients SET secret_hash = ?, updated_at = ? WHERE client_id = ?').run(secretHash, now, clientId).changes === 1;
    },

    // ---- authorization code ----
    createAuthCode({ codeHash, clientId, address, redirectUri, role, authTime, now, ttl }) {
      q('INSERT INTO auth_codes (code_hash, client_id, address, redirect_uri, role, auth_time, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(codeHash, clientId, address, redirectUri, role, authTime, now, now + ttl);
    },
    getAuthCode: (codeHash) => q('SELECT * FROM auth_codes WHERE code_hash = ?').get(codeHash),
    /** Dùng mã một lần (atomic). */
    consumeAuthCode(codeHash, now) {
      return q('UPDATE auth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?').run(now, codeHash, now).changes === 1;
    },

    // ---- session ----
    createSession({ id, address, now, ttl }) {
      q('INSERT INTO sessions (id, address, created_at, expires_at) VALUES (?, ?, ?, ?)').run(id, address, now, now + ttl);
    },
    getActiveSession(id, now) {
      return q('SELECT * FROM sessions WHERE id = ? AND revoked_at IS NULL AND expires_at > ?').get(id, now);
    },
    revokeSession(id, now) {
      q('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now, id);
    },

    // ---- user + nhật ký ----
    touchUser(address, now) {
      q('INSERT INTO users (address, first_login_at, last_login_at) VALUES (?, ?, ?) ON CONFLICT(address) DO UPDATE SET last_login_at = excluded.last_login_at')
        .run(address, now, now);
    },
    listUsers: (limit = 200) => q('SELECT * FROM users ORDER BY last_login_at DESC LIMIT ?').all(limit),
    logLogin({ address, clientId = null, result, ip = null, userAgent = null, now }) {
      q('INSERT INTO login_logs (address, client_id, result, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(address, clientId, result, ip, userAgent ? String(userAgent).slice(0, 300) : null, now);
    },
    listLogs: (limit = 100) => q(`SELECT l.*, c.name AS client_name FROM login_logs l
      LEFT JOIN clients c ON c.client_id = l.client_id ORDER BY l.id DESC LIMIT ?`).all(limit),
    listUserHistory: (address, limit = 50) => q(`SELECT l.*, c.name AS client_name FROM login_logs l
      LEFT JOIN clients c ON c.client_id = l.client_id WHERE l.address = ? AND l.result = 'SUCCESS' ORDER BY l.id DESC LIMIT ?`).all(address, limit),

    // ---- dữ liệu giả lập cho chế độ offline ----
    getDevIdentity: (address) => q('SELECT * FROM dev_identities WHERE address = ?').get(address.toLowerCase()),
    setDevIdentity(address, { registered, active }) {
      const cur = q('SELECT * FROM dev_identities WHERE address = ?').get(address.toLowerCase()) || { registered: 1, active: 1 };
      q('INSERT INTO dev_identities (address, registered, active) VALUES (?, ?, ?) ON CONFLICT(address) DO UPDATE SET registered = excluded.registered, active = excluded.active')
        .run(address.toLowerCase(), Number(registered ?? cur.registered), Number(active ?? cur.active));
    },
    getDevRole: (clientId, address) => q('SELECT role FROM dev_roles WHERE client_id = ? AND address = ?').get(clientId, address.toLowerCase())?.role,
    setDevRole(clientId, address, role) {
      q('INSERT INTO dev_roles (client_id, address, role) VALUES (?, ?, ?) ON CONFLICT(client_id, address) DO UPDATE SET role = excluded.role')
        .run(clientId, address.toLowerCase(), role);
    },

    /** Dọn nonce/mã/phiên đã hết hạn quá 1 ngày. */
    purgeExpired(now) {
      const day = 24 * 60 * 60 * 1000;
      q('DELETE FROM nonces WHERE expires_at < ?').run(now - day);
      q('DELETE FROM auth_codes WHERE expires_at < ?').run(now - day);
      q('DELETE FROM sessions WHERE expires_at < ?').run(now - day);
    },
  };
}
