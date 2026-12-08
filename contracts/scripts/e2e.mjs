// Kiểm thử đầu-cuối trên chain thật (Hardhat node local):
//   BlockAuthRegistry (deploy thật) <- eth_call - BlockAuth Server (chế độ on-chain) <- OAuth - Demo Shop
// Ví ký bằng ethers.Wallet.signMessage (cùng chuẩn EIP-191 với MetaMask), giao dịch gửi thật lên chain.
// Chạy: cd contracts && npm run e2e
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ethers } from 'ethers';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const require = createRequire(import.meta.url);
const imp = (rel) => import(pathToFileURL(path.join(root, rel)).href);

const RPC_PORT = Number(process.env.E2E_RPC_PORT || 8546);
const RPC_URL = `http://127.0.0.1:${RPC_PORT}`;
const MNEMONIC = 'test test test test test test test test test test test junk'; // tài khoản mặc định của Hardhat
const CHAIN_ID = 31337;

let passed = 0;
async function step(name, fn) {
  process.stdout.write(`  • ${name} ... `);
  await fn();
  passed++;
  console.log('ok');
}

async function freePort() {
  const s = http.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  return port;
}

async function startChain() {
  const cli = path.join(path.dirname(require.resolve('hardhat/package.json')), 'internal', 'cli', 'bootstrap.js');
  const proc = spawn(process.execPath, [cli, 'node', '--port', String(RPC_PORT), '--hostname', '127.0.0.1'], { cwd: path.join(here, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true, cacheTimeout: -1 });
  provider.pollingInterval = 50;
  for (let i = 0; i < 150; i++) {
    if (proc.exitCode !== null) throw new Error('hardhat node exited:\n' + log);
    try { await provider.getBlockNumber(); return { proc, provider }; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  proc.kill();
  throw new Error('hardhat node did not start:\n' + log);
}

/** Trình duyệt tối giản: cookie jar theo origin, không tự theo redirect. */
function browser() {
  const jars = new Map();
  return async function go(url, { method = 'GET', body, headers = {} } = {}) {
    const u = new URL(url);
    const jar = jars.get(u.host) || new Map();
    jars.set(u.host, jar);
    const h = { ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body !== undefined) { h['content-type'] = 'application/json'; h.origin = u.origin; }
    const res = await fetch(url, { method: body !== undefined && method === 'GET' ? 'POST' : method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const i = pair.indexOf('=');
      if (attrs.some((a) => a.trim() === 'Max-Age=0')) jar.delete(pair.slice(0, i)); else jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const type = res.headers.get('content-type') || '';
    return { status: res.status, location: res.headers.get('location'), data: type.includes('json') ? await res.json() : await res.text() };
  };
}

/** Thông điệp SIWE y như dist/api.js của Portal tạo ra. */
function siwe(origin, address, nonce) {
  const u = new URL(origin);
  const now = Date.now();
  return `${u.host} wants you to sign in with your Ethereum account:\n${address}\n\nDang nhap vao BlockAuth.\n\nURI: ${origin}/authorize\nVersion: 1\nChain ID: ${CHAIN_ID}\nNonce: ${nonce}\nIssued At: ${new Date(now).toISOString()}\nExpiration Time: ${new Date(now + 300000).toISOString()}`;
}

async function portalLogin(go, base, wallet, oauth) {
  const { data } = await go(`${base}/api/auth/nonce`);
  const message = siwe(base, wallet.address, data.nonce);
  return go(`${base}/api/auth/verify`, { body: { message, signature: await wallet.signMessage(message), ...oauth } });
}

async function main() {
  console.log(`Starting hardhat node on ${RPC_URL} ...`);
  const { proc, provider } = await startChain();
  const cleanup = [];
  try {
    const root0 = ethers.HDNodeWallet.fromPhrase(MNEMONIC, undefined, "m/44'/60'/0'/0");
    const [admin, alice, bob, carol] = [0, 1, 2, 3].map((i) => root0.deriveChild(i).connect(provider));
    const artifact = JSON.parse(fs.readFileSync(path.join(here, '..', 'artifacts', 'contracts', 'BlockAuthRegistry.sol', 'BlockAuthRegistry.json'), 'utf8'));
    const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, admin);
    const registry = await factory.deploy(admin.address);
    await registry.waitForDeployment();
    const registryAddress = await registry.getAddress();
    const as = (w) => registry.connect(w);
    const wait = async (txp) => (await txp).wait();
    console.log(`BlockAuthRegistry at ${registryAddress}`);

    // ---- BlockAuth Server (in-process, chế độ on-chain, không cache để thấy thay đổi ngay) ----
    const { loadConfig } = await imp('server/src/config.js');
    const { openDatabase } = await imp('server/src/db.js');
    const { RpcRegistry } = await imp('server/src/registry.js');
    const { SigningKey } = await imp('server/src/jwt.js');
    const { createApp } = await imp('server/src/app.js');
    const baPort = await freePort();
    const shopPort = await freePort();
    const base = `http://127.0.0.1:${baPort}`;
    const shopBase = `http://127.0.0.1:${shopPort}`;
    const config = loadConfig({
      NODE_ENV: 'test', PORT: String(baPort), PUBLIC_ORIGIN: base, CHAIN_ID: String(CHAIN_ID), RPC_URL, REGISTRY_ADDRESS: registryAddress,
      DATABASE_PATH: ':memory:', SIGNING_KEY_PATH: '', STATIC_DIR: path.join(root, 'dist'), SHOP_URL: shopBase,
    });
    const store = openDatabase(':memory:');
    const server = createApp({ config, store, registry: new RpcRegistry({ rpcUrl: RPC_URL, address: registryAddress, cacheMs: 0 }), signingKey: SigningKey.loadOrCreate('') });
    await new Promise((r) => server.listen(baPort, '127.0.0.1', r));
    cleanup.push(() => new Promise((r) => { server.closeAllConnections(); server.close(r); }));

    const { encodeCall, roleId } = await imp('dist/ethereum.js');
    console.log(`BlockAuth Server at ${base}\n`);

    const adminBrowser = browser();
    let shopApp;

    await step('/config.js exposes the deployed registry and chain to the portal', async () => {
      const r = await adminBrowser(`${base}/config.js`);
      assert.match(r.data, new RegExp(`"chainId":${CHAIN_ID}`));
      assert.match(r.data, new RegExp(`"registry":"${registryAddress}"`));
    });

    await step('unregistered wallet is told to register (IDENTITY_NOT_REGISTERED)', async () => {
      const r = await portalLogin(browser(), base, carol);
      assert.equal(r.status, 403);
      assert.equal(r.data.code, 'IDENTITY_NOT_REGISTERED');
    });

    await step('registerIdentity() transaction, then the admin signs in and has ADMIN_ROLE', async () => {
      // Gửi đúng calldata mà Portal gửi (registerSelector của dist/ethereum.js)
      await wait(admin.sendTransaction({ to: registryAddress, data: encodeCall('registerIdentity()') }));
      const r = await portalLogin(adminBrowser, base, admin);
      assert.equal(r.status, 200, JSON.stringify(r.data));
      const me = await adminBrowser(`${base}/api/me`);
      assert.equal(me.data.status, 'Active');
      assert.equal(me.data.registry_mode, 'chain');
      assert.equal((await adminBrowser(`${base}/api/admin/overview`)).status, 200);
    });

    await step('non-admin wallet cannot use admin APIs (hasRole on chain)', async () => {
      await wait(as(alice).registerIdentity());
      const b = browser();
      await portalLogin(b, base, alice);
      assert.equal((await b(`${base}/api/admin/overview`)).data.code, 'NOT_ADMIN');
    });

    await step('admin creates the Demo Shop app; it is not on chain yet', async () => {
      const r = await adminBrowser(`${base}/api/admin/apps`, { body: { name: 'Demo Shop', redirect_uris: [`${shopBase}/callback`] } });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      shopApp = r.data;
      assert.equal(shopApp.app_id, ethers.keccak256(ethers.toUtf8Bytes(shopApp.client_id)));
      const ov = await adminBrowser(`${base}/api/admin/overview`);
      assert.equal(ov.data.apps.find((a) => a.client_id === shopApp.client_id).on_chain.registered, false);
    });

    // ---- Demo Shop ----
    const { loadConfig: shopLoad } = await imp('demo-shop/src/config.js');
    const { createShop } = await imp('demo-shop/src/app.js');
    const shop = () => createShop({ config: shopLoad({ NODE_ENV: 'test', PORT: String(shopPort), PUBLIC_ORIGIN: shopBase, BLOCKAUTH_URL: base, CLIENT_ID: shopApp.client_id, CLIENT_SECRET: shopApp.client_secret }) });

    /** Người dùng bấm "Đăng nhập bằng BlockAuth" ở cửa hàng; trả về { go, verify, finish } */
    async function shopLogin(wallet) {
      const go = browser();
      const start = await go(`${shopBase}/login`);
      assert.equal(start.status, 302);
      const authz = new URL(start.location);
      assert.equal((await go(authz.href)).status, 200); // trang ký ví của Portal
      const p = Object.fromEntries(authz.searchParams);
      const verify = await portalLogin(go, base, wallet, { client_id: p.client_id, redirect_uri: p.redirect_uri, state: p.state });
      return { go, verify };
    }

    const shopServer = shop();
    await new Promise((r) => shopServer.listen(shopPort, '127.0.0.1', r));
    cleanup.push(() => new Promise((r) => { shopServer.closeAllConnections(); shopServer.close(r); }));

    await step('app not registered on chain -> APP_ACCESS_DENIED', async () => {
      const { verify } = await shopLogin(alice);
      assert.equal(verify.status, 403);
      assert.equal(verify.data.code, 'APP_ACCESS_DENIED');
    });

    await step('admin registers the app on chain with portal-encoded calldata', async () => {
      await wait(admin.sendTransaction({ to: registryAddress, data: encodeCall('registerApp(bytes32,address)', [shopApp.app_id, admin.address]) }));
      const [registered, active, owner] = await registry.getApp(shopApp.app_id);
      assert.deepEqual([registered, active, owner], [true, true, admin.address]);
      const ov = await adminBrowser(`${base}/api/admin/overview`);
      assert.deepEqual(ov.data.apps.find((a) => a.client_id === shopApp.client_id).on_chain, { registered: true, active: true, owner: admin.address.toLowerCase() });
    });

    await step('alice signs in to Demo Shop as USER (full OAuth flow, ID token verified via JWKS)', async () => {
      const { go, verify } = await shopLogin(alice);
      assert.equal(verify.status, 200, JSON.stringify(verify.data));
      assert.equal(verify.data.role, 'USER');
      const cb = await go(verify.data.redirect_url);
      assert.equal(cb.status, 302, cb.data);
      assert.equal(cb.location, '/account');
      const acc = await go(`${shopBase}/account`);
      assert.ok(acc.data.includes(alice.address));
      assert.equal((await go(`${shopBase}/admin`)).status, 403);
    });

    await step('admin assigns ADMIN app role on chain; bob reaches the shop admin page', async () => {
      await wait(as(bob).registerIdentity());
      await wait(admin.sendTransaction({ to: registryAddress, data: encodeCall('setAppRole(bytes32,address,bytes32)', [shopApp.app_id, bob.address, roleId('ADMIN')]) }));
      const { go, verify } = await shopLogin(bob);
      assert.equal(verify.data.role, 'ADMIN');
      await go(verify.data.redirect_url);
      const r = await go(`${shopBase}/admin`);
      assert.equal(r.status, 200);
      assert.match(r.data, /Quản trị cửa hàng/);
      const me = browser();
      await portalLogin(me, base, bob);
      const roles = (await me(`${base}/api/me`)).data.roles;
      assert.deepEqual(roles.find((x) => x.client_id === shopApp.client_id).role, 'ADMIN');
    });

    await step('admin disables alice on chain -> sign-in refused; re-enable restores it', async () => {
      await wait(admin.sendTransaction({ to: registryAddress, data: encodeCall('setIdentityActive(address,bool)', [alice.address, false]) }));
      const r = await portalLogin(browser(), base, alice);
      assert.equal(r.data.code, 'IDENTITY_DISABLED');
      const ov = await adminBrowser(`${base}/api/admin/overview`);
      assert.equal(ov.data.users.find((u) => u.address === alice.address).status, 'Disabled');
      await wait(as(admin).setIdentityActive(alice.address, true));
      assert.equal((await portalLogin(browser(), base, alice)).status, 200);
    });

    await step('wallet locked between sign-in and token exchange -> token refused', async () => {
      const { go, verify } = await shopLogin(alice);
      assert.equal(verify.status, 200);
      await wait(as(admin).setAppAccess(shopApp.app_id, alice.address, false));
      const cb = await go(verify.data.redirect_url);
      assert.equal(cb.status, 400);
      assert.match(cb.data, /invalid_grant/);
      // Chặn riêng ứng dụng không ảnh hưởng đăng nhập vào Portal
      assert.equal((await portalLogin(browser(), base, alice)).status, 200);
      await wait(as(admin).setAppAccess(shopApp.app_id, alice.address, true));
    });

    await step('non-admin wallet cannot change roles on chain', async () => {
      await assert.rejects(wait(as(alice).setAppRole(shopApp.app_id, alice.address, roleId('ADMIN'))));
      assert.equal(await registry.getAppRole(shopApp.app_id, alice.address), ethers.ZeroHash);
    });

    console.log(`\nE2E: ${passed} steps passed on a real local chain.`);
  } finally {
    for (const fn of cleanup.reverse()) await fn().catch(() => {});
    provider.destroy();
    proc.kill();
  }
}

main().catch((err) => {
  console.error('\nE2E FAILED:', err);
  process.exitCode = 1;
});
