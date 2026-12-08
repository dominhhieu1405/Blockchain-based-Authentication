// API cho BlockAuth Portal: hồ sơ người dùng, trang quản trị, quản lý ứng dụng tích hợp.
import { randomToken, sha256 } from '../db.js';
import { HttpError, SECURITY_HEADERS } from '../http.js';
import { appIdFor, isAddress, toChecksumAddress } from '../eth.js';

const iso = (ms) => new Date(ms).toISOString();
const statusText = (id) => (!id.registered ? 'Not registered' : id.active ? 'Active' : 'Disabled');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** redirect_uri phải là URL tuyệt đối, không có #fragment, dùng https (trừ localhost khi phát triển). */
export function validateRedirectUris(list) {
  if (!Array.isArray(list) || list.length === 0 || list.length > 10) {
    throw new HttpError(400, 'INVALID_REDIRECT_URI', 'redirect_uris must be a list of 1-10 URLs.');
  }
  return list.map((value) => {
    let u;
    try { u = new URL(value); } catch { throw new HttpError(400, 'INVALID_REDIRECT_URI', `Invalid URL: ${value}`); }
    if (u.hash) throw new HttpError(400, 'INVALID_REDIRECT_URI', 'redirect_uri must not contain a #fragment.');
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname))) {
      throw new HttpError(400, 'INVALID_REDIRECT_URI', 'redirect_uri must use https (http is allowed only for localhost).');
    }
    if (u.username || u.password) throw new HttpError(400, 'INVALID_REDIRECT_URI', 'redirect_uri must not contain credentials.');
    return u.toString();
  });
}

const cleanName = (name) => {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
    throw new HttpError(400, 'INVALID_NAME', 'name must be 1-80 characters.');
  }
  return name.trim();
};

const publicClient = (c) => ({
  client_id: c.client_id, app_id: appIdFor(c.client_id), name: c.name,
  redirect_uris: c.redirect_uris, status: c.status, created_at: iso(c.created_at),
});

export function portalRoutes(ctx) {
  const { config, store, registry } = ctx;

  const requireSession = (session) => {
    if (!session) throw new HttpError(401, 'NOT_SIGNED_IN', 'Sign in with your wallet first.');
    return session;
  };
  const requireAdmin = async (session) => {
    requireSession(session);
    if (!(await registry.isAdmin(session.address))) throw new HttpError(403, 'NOT_ADMIN', 'This wallet does not have the ADMIN role.');
  };

  /** GET /api/me: hồ sơ của ví đang đăng nhập */
  async function me(req, res, { session }) {
    requireSession(session);
    const identity = await registry.identity(session.address);
    const roles = [];
    for (const c of store.listClients()) {
      if (c.status !== 'ACTIVE') continue;
      const appId = appIdFor(c.client_id);
      registry.remember?.(appId, c.client_id);
      roles.push({ client_id: c.client_id, name: c.name, role: await registry.appRole(appId, session.address) });
    }
    const history = store.listUserHistory(session.address).map((l) => ({ name: l.client_name || 'BlockAuth Portal', time: iso(l.created_at) }));
    return { address: session.address, status: statusText(identity), registry_mode: registry.mode, roles, history };
  }

  /**
   * GET /config.js: cấu hình công khai cho Portal, sinh từ .env của máy chủ
   * (thay file tĩnh dist/config.js) để CHAIN_ID / REGISTRY_ADDRESS chỉ cần khai báo một chỗ.
   */
  async function publicConfig(req, res) {
    const value = {
      chainId: config.chainId,
      registry: registry.mode === 'chain' ? registry.address : '',
      shopUrl: config.shopUrl,
      registryMode: registry.mode,
    };
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(`// Sinh tự động bởi BlockAuth Server từ .env (CHAIN_ID, REGISTRY_ADDRESS, SHOP_URL).
export const config = ${JSON.stringify(value)};
`);
  }

  /** Trạng thái on-chain của ứng dụng; null nếu không đọc được hợp đồng. */
  async function onChain(appId) {
    try { return await registry.appStatus(appId); } catch { return null; }
  }

  /** GET /api/admin/overview: người dùng, ứng dụng, nhật ký đăng nhập */
  async function overview(req, res, { session }) {
    await requireAdmin(session);
    const users = [];
    for (const u of store.listUsers(100)) {
      let status = 'Unknown';
      try { status = statusText(await registry.identity(u.address)); } catch { /* RPC lỗi: vẫn trả danh sách */ }
      users.push({ address: u.address, status, last_login: iso(u.last_login_at) });
    }
    const apps = [];
    for (const c of store.listClients()) {
      const appId = appIdFor(c.client_id);
      apps.push({ ...publicClient(c), on_chain: await onChain(appId) });
    }
    return {
      registry_mode: registry.mode,
      registry_address: registry.mode === 'chain' ? registry.address : null,
      chain_id: config.chainId,
      users,
      apps,
      logs: store.listLogs(100).map((l) => ({ address: l.address, name: l.client_name || 'BlockAuth Portal', result: l.result, time: iso(l.created_at) })),
    };
  }

  async function listApps(req, res, { session }) {
    await requireAdmin(session);
    return { apps: store.listClients().map(publicClient) };
  }

  /** POST /api/admin/apps { name, redirect_uris } -> client_secret chỉ hiện một lần */
  async function createApp(req, res, { session, body, now }) {
    await requireAdmin(session);
    const name = cleanName(body.name);
    const redirectUris = validateRedirectUris(body.redirect_uris);
    const clientId = 'ba_' + randomToken(12);
    const secret = randomToken(32);
    store.createClient({ clientId, name, secretHash: sha256(secret), redirectUris, now });
    res.statusCode = 201;
    return {
      ...publicClient(store.getClient(clientId)),
      client_secret: secret,
      next_step: 'Call registerApp(app_id, owner) on BlockAuthRegistry so wallets can sign in to this app.',
    };
  }

  /** PATCH /api/admin/apps/:id { name?, redirect_uris?, status? } */
  async function updateApp(req, res, { session, body, params, now }) {
    await requireAdmin(session);
    const patch = {};
    if (body.name !== undefined) patch.name = cleanName(body.name);
    if (body.redirect_uris !== undefined) patch.redirectUris = validateRedirectUris(body.redirect_uris);
    if (body.status !== undefined) {
      if (!['ACTIVE', 'DISABLED'].includes(body.status)) throw new HttpError(400, 'INVALID_STATUS', 'status must be ACTIVE or DISABLED.');
      patch.status = body.status;
    }
    const updated = store.updateClient(params.id, patch, now);
    if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Application not found.');
    return publicClient(updated);
  }

  /** POST /api/admin/apps/:id/secret -> cấp client_secret mới, secret cũ hết hiệu lực ngay */
  async function rotateSecret(req, res, { session, params, now }) {
    await requireAdmin(session);
    const secret = randomToken(32);
    if (!store.setClientSecret(params.id, sha256(secret), now)) throw new HttpError(404, 'NOT_FOUND', 'Application not found.');
    return { client_id: params.id, client_secret: secret };
  }

  // ---- chỉ có ở chế độ offline (chưa deploy smart contract) ----
  const requireOffline = () => {
    if (registry.mode !== 'offline') throw new HttpError(409, 'ON_CHAIN_MODE', 'Identities and roles are managed on BlockAuthRegistry.');
  };
  const checkAddress = (a) => {
    if (!isAddress(a)) throw new HttpError(400, 'INVALID_ADDRESS', 'Invalid wallet address.');
    return toChecksumAddress(a);
  };

  async function devIdentity(req, res, { session, body, params }) {
    await requireAdmin(session);
    requireOffline();
    const address = checkAddress(params.address);
    store.setDevIdentity(address, { registered: body.registered, active: body.active });
    return { address, ...(await registry.identity(address)) };
  }

  async function devRole(req, res, { session, body }) {
    await requireAdmin(session);
    requireOffline();
    const address = checkAddress(body.address);
    if (!store.getClient(body.client_id)) throw new HttpError(404, 'NOT_FOUND', 'Application not found.');
    if (typeof body.role !== 'string' || !/^[A-Z][A-Z0-9_]{0,31}$/.test(body.role)) throw new HttpError(400, 'INVALID_ROLE', 'role must be like USER or ADMIN.');
    store.setDevRole(body.client_id, address, body.role);
    return { client_id: body.client_id, address, role: body.role };
  }

  const admin = { sameOrigin: true };
  return [
    ['GET', '/config.js', publicConfig, { raw: true }],
    ['GET', '/api/me', me],
    ['GET', '/api/admin/overview', overview],
    ['GET', '/api/admin/apps', listApps],
    ['POST', '/api/admin/apps', createApp, admin],
    ['PATCH', '/api/admin/apps/:id', updateApp, admin],
    ['POST', '/api/admin/apps/:id/secret', rotateSecret, admin],
    ['PUT', '/api/admin/dev/identities/:address', devIdentity, admin],
    ['PUT', '/api/admin/dev/roles', devRole, admin],
  ];
}
