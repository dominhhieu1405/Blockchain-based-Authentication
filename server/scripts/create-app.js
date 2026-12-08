// Tạo ứng dụng tích hợp (OAuth client) ngay trên máy chủ, không cần qua trang Quản trị.
// client_secret không in ra màn hình mà ghi thẳng vào file .env của website (quyền 600).
//
//   npm run create-app -- --name "Demo Shop" --redirect https://shop.example.com/callback --write-env ../demo-shop/.env
//   npm run create-app -- --client-id ba_xxx --rotate --write-env ../demo-shop/.env   (cấp secret mới cho app có sẵn)
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config.js';
import { openDatabase, randomToken, sha256 } from '../src/db.js';
import { appIdFor } from '../src/eth.js';
import { validateRedirectUris } from '../src/routes/portal.js';

const { values: opt } = parseArgs({
  options: {
    name: { type: 'string' },
    redirect: { type: 'string', multiple: true },
    'client-id': { type: 'string' },
    rotate: { type: 'boolean', default: false },
    'write-env': { type: 'string' },
  },
});

/** Ghi/ghi đè các khóa trong file .env (tạo từ .env.example cạnh nó nếu chưa có). */
export function writeEnv(file, values) {
  const example = path.join(path.dirname(file), '.env.example');
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : fs.existsSync(example) ? fs.readFileSync(example, 'utf8') : '';
  for (const [key, value] of Object.entries(values)) {
    const re = new RegExp(`^${key}=.*$`, 'm');
    text = re.test(text) ? text.replace(re, `${key}=${value}`) : `${text.replace(/\n?$/, '\n')}${key}=${value}\n`;
  }
  fs.writeFileSync(file, text, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

const config = loadConfig({ ...process.env, NODE_ENV: process.env.NODE_ENV === 'production' ? 'production' : 'test' });
const store = openDatabase(config.dbPath);
const now = Date.now();
const secret = randomToken(32);
let clientId;

if (opt['client-id']) {
  clientId = opt['client-id'];
  if (!store.getClient(clientId)) fail(`Unknown client_id ${clientId}`);
  if (!opt.rotate) fail('Pass --rotate to issue a new client_secret for an existing app.');
  store.setClientSecret(clientId, sha256(secret), now);
} else {
  if (!opt.name || !opt.redirect?.length) fail('Usage: --name "Demo Shop" --redirect https://shop.example.com/callback [--write-env ../demo-shop/.env]');
  let redirectUris;
  try { redirectUris = validateRedirectUris(opt.redirect); } catch (e) { fail(e.message); }
  clientId = 'ba_' + randomToken(12);
  store.createClient({ clientId, name: opt.name.trim().slice(0, 80), secretHash: sha256(secret), redirectUris, now });
}
store.close();

const appId = appIdFor(clientId);
if (opt['write-env']) {
  const file = path.resolve(opt['write-env']);
  writeEnv(file, { CLIENT_ID: clientId, CLIENT_SECRET: secret });
  console.log(`client_id: ${clientId}\napp_id:    ${appId}\nclient_secret written to ${file} (not shown).`);
} else {
  console.log(`client_id:     ${clientId}\napp_id:        ${appId}\nclient_secret: ${secret}\n(Shown once. Store it only on the website's server.)`);
}
console.log(`Next: register the app on chain -> CLIENT_ID=${clientId} npx hardhat run scripts/register-app.js --network <network> (in contracts/)`);
