// Kiểm thử chế độ on-chain bằng một JSON-RPC giả lập BlockAuthRegistry (eth_call).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { RpcRegistry, ADMIN_ROLE } from '../src/registry.js';
import { selector, keccakHex } from '../src/eth.js';
import { makeWallet, startServer } from './helpers.js';

const REGISTRY = '0x' + '42'.repeat(20);
const admin = makeWallet();
const member = makeWallet();
const stranger = makeWallet(); // chưa đăng ký
const banned = makeWallet(); // đã khóa

// Trạng thái "trên chuỗi" của hợp đồng giả
const identities = new Map([
  [admin.address.toLowerCase(), [true, true]],
  [member.address.toLowerCase(), [true, true]],
  [banned.address.toLowerCase(), [true, false]],
]);
const roles = new Map(); // `${appId}:${addr}` -> bytes32
const apps = new Set(); // appId đã registerApp
let rpcDown = false;
const calls = [];

const word = (v) => (typeof v === 'boolean' ? (v ? 1n : 0n) : BigInt(v)).toString(16).padStart(64, '0');
const addrArg = (data, i) => '0x' + data.slice(10 + 64 * i + 24, 10 + 64 * (i + 1)).toLowerCase();
const b32Arg = (data, i) => '0x' + data.slice(10 + 64 * i, 10 + 64 * (i + 1));

function contract(data) {
  const sel = data.slice(0, 10);
  if (sel === selector('getIdentity(address)')) {
    const [reg, act] = identities.get(addrArg(data, 0)) || [false, false];
    return '0x' + word(reg) + word(act) + word(reg ? 1765000000 : 0);
  }
  if (sel === selector('canLogin(bytes32,address)')) {
    const [reg, act] = identities.get(addrArg(data, 1)) || [false, false];
    return '0x' + word(reg && act);
  }
  if (sel === selector('getAppRole(bytes32,address)')) {
    return '0x' + (roles.get(`${b32Arg(data, 0)}:${addrArg(data, 1)}`) || '0'.repeat(64));
  }
  if (sel === selector('getApp(bytes32)')) {
    const reg = apps.has(b32Arg(data, 0));
    return '0x' + word(reg) + word(reg) + (reg ? admin.address.slice(2).toLowerCase().padStart(64, '0') : word(0)) + word(reg ? 1765000000 : 0);
  }
  if (sel === selector('hasRole(bytes32,address)')) {
    return '0x' + word(b32Arg(data, 0) === ADMIN_ROLE && addrArg(data, 1) === admin.address.toLowerCase());
  }
  throw new Error('unknown selector ' + sel);
}

let rpc, S;
before(async () => {
  rpc = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const { id, method, params } = JSON.parse(raw);
    if (rpcDown) { res.writeHead(502); return res.end('bad gateway'); }
    assert.equal(method, 'eth_call');
    assert.equal(params[0].to, REGISTRY);
    calls.push(params[0].data);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result: contract(params[0].data) }));
  });
  await new Promise((r) => rpc.listen(0, '127.0.0.1', r));
  const rpcUrl = `http://127.0.0.1:${rpc.address().port}`;
  S = await startServer({ registry: () => new RpcRegistry({ rpcUrl, address: REGISTRY, cacheMs: 0 }) });
});
after(async () => { await S.close(); rpc.close(); });

test('on-chain admin (hasRole ADMIN_ROLE) can manage apps; others cannot', async () => {
  const a = S.client();
  await a.login(admin);
  const created = await a.call('/api/admin/apps', { body: { name: 'Chain Shop', redirect_uris: ['https://shop.example/callback'] } });
  assert.equal(created.status, 201);
  const m = S.client();
  await m.login(member);
  assert.equal((await m.call('/api/admin/overview')).data.code, 'NOT_ADMIN');
  // Chế độ on-chain không cho dùng API giả lập
  assert.equal((await a.call('/api/admin/dev/roles', { method: 'PUT', body: {} })).data.code, 'ON_CHAIN_MODE');
});

test('sign-in checks getIdentity on chain', async () => {
  assert.equal((await S.client().login(stranger)).data.code, 'IDENTITY_NOT_REGISTERED');
  assert.equal((await S.client().login(banned)).data.code, 'IDENTITY_DISABLED');
  const me = S.client();
  await me.login(member);
  assert.equal((await me.call('/api/me')).data.status, 'Active');
});

test('ID token carries the on-chain app role (bytes32 = keccak256("ADMIN"))', async () => {
  const a = S.client();
  await a.login(admin);
  const shop = (await a.call('/api/admin/apps', { body: { name: 'Role Shop', redirect_uris: ['https://shop.example/cb2'] } })).data;
  roles.set(`${shop.app_id}:${member.address.toLowerCase()}`, keccakHex('ADMIN').slice(2));
  const r = await S.client().login(member, { client_id: shop.client_id, redirect_uri: 'https://shop.example/cb2', state: 'abcdefgh-chain' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.role, 'ADMIN');
  const code = new URL(r.data.redirect_url).searchParams.get('code');
  // Ví bị khóa sau khi nhận mã -> đổi token bị từ chối (kiểm tra lại canLogin)
  identities.set(member.address.toLowerCase(), [true, false]);
  const tok = await S.client().call('/api/oauth/token', { body: { grant_type: 'authorization_code', code, redirect_uri: 'https://shop.example/cb2', client_id: shop.client_id, client_secret: shop.client_secret }, origin: null });
  identities.set(member.address.toLowerCase(), [true, true]);
  assert.equal(tok.data.error, 'invalid_grant');
});

test('/config.js and admin overview expose the on-chain registry', async () => {
  const cfg = await S.client().call('/config.js');
  assert.match(cfg.data, new RegExp(`"registry":"${REGISTRY}"`));
  assert.match(cfg.data, /"registryMode":"chain"/);
  const a = S.client();
  await a.login(admin);
  const shop = (await a.call('/api/admin/apps', { body: { name: 'Status Shop', redirect_uris: ['https://shop.example/cb3'] } })).data;
  apps.add(shop.app_id);
  const ov = (await a.call('/api/admin/overview')).data;
  assert.equal(ov.registry_mode, 'chain');
  assert.equal(ov.registry_address, REGISTRY);
  const listed = ov.apps.find((x) => x.client_id === shop.client_id);
  assert.deepEqual(listed.on_chain, { registered: true, active: true, owner: admin.address.toLowerCase() });
  const other = ov.apps.find((x) => x.name === 'Chain Shop');
  assert.equal(other.on_chain.registered, false);
});

test('calldata uses the documented ABI', () => {
  assert.ok(calls.some((d) => d.startsWith(selector('getIdentity(address)')) && d.length === 10 + 64));
  assert.ok(calls.some((d) => d.startsWith(selector('canLogin(bytes32,address)')) && d.length === 10 + 128));
  assert.ok(calls.some((d) => d.startsWith(selector('hasRole(bytes32,address)')) && d.slice(10, 74) === ADMIN_ROLE.slice(2)));
});

test('RPC outage returns 503 REGISTRY_UNAVAILABLE instead of letting anyone in', async () => {
  rpcDown = true;
  const r = await S.client().login(member);
  rpcDown = false;
  assert.equal(r.status, 503);
  assert.equal(r.data.code, 'REGISTRY_UNAVAILABLE');
});
