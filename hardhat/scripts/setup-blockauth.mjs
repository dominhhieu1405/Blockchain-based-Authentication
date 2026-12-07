// Chạy từ npm --prefix hardhat run setup:local. Mọi giao dịch chỉ gửi đến Hardhat 31337.
import {readFile, writeFile, rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {parseEnv} from 'node:util';
import {Contract, ContractFactory, JsonRpcProvider, id} from 'ethers';
import solc from 'solc';
import {openDatabase, sha256} from '../../server/src/db.js';

const root = new URL('../../', import.meta.url);
const rpc = 'http://127.0.0.1:8545';
const portal = 'http://localhost:3001';
const shop = 'http://localhost:3000';
const clientId = 'demo-shop';
const callback = shop + '/callback';
const marker = '# BlockAuth · cấu hình kiểm thử local tự sinh';
const token = () => randomBytes(32).toString('hex');

async function previous(path) {
  try {
    const text = await readFile(new URL(path,root),'utf8');
    if (!text.startsWith(marker)) throw Error('Đã có cấu hình riêng tại '+path+'. Sao lưu hoặc đổi tên tệp này trước khi chạy cấu hình local.');
    return parseEnv(text);
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

async function writeEnv(path, values) {
  const dest = new URL(path, root);
  const temp = new URL(path+'.'+process.pid+'.tmp', root);
  const text = marker+'\n'+Object.entries(values).map(([key,value]) => key+'='+value).join('\n')+'\n';
  await writeFile(temp,text,{mode:0o600});
  await rename(temp,dest);
}

const [serverEnv, shopEnv] = await Promise.all([previous('server/.env'),previous('demo-shop/.env.local')]);
const provider = new JsonRpcProvider(rpc);
if (BigInt(await provider.send('eth_chainId',[])) !== 31337n) throw Error('RPC phải là mạng Hardhat local, chain ID 31337.');
const admin = await provider.getSigner(0);
const adminAddress = await admin.getAddress();
const source = await readFile(new URL('../contracts/BlockAuthRegistryLocal.sol',import.meta.url),'utf8');
const name = 'BlockAuthRegistryLocal';
const input = {language:'Solidity',sources:{[name+'.sol']:{content:source}},settings:{evmVersion:'paris',outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}};
const build = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = build.errors?.filter(x=>x.severity==='error') || [];
if (errors.length) throw Error(errors.map(x=>x.formattedMessage).join('\n'));
const artifact = build.contracts[name+'.sol'][name];
let registry;
if (serverEnv.REGISTRY_ADDRESS && await provider.getCode(serverEnv.REGISTRY_ADDRESS) === '0x'+artifact.evm.deployedBytecode.object) {
  registry = new Contract(serverEnv.REGISTRY_ADDRESS,artifact.abi,admin);
} else {
  registry = await new ContractFactory(artifact.abi,artifact.evm.bytecode.object,admin).deploy();
  await registry.waitForDeployment();
}
const address = await registry.getAddress();
if ((await registry.admin()) !== adminAddress) throw Error('Ví đầu tiên của Hardhat không quản lý Registry hiện có.');
if (!(await registry.getIdentity(adminAddress))[0]) await (await registry.registerIdentity()).wait();
const appId = id(clientId);
if ((await registry.apps(appId)).owner === '0x0000000000000000000000000000000000000000') {
  await (await registry.registerApp(appId,adminAddress)).wait();
}
if ((await registry.getAppRole(appId,adminAddress)) !== id('ADMIN')) {
  await (await registry.grantAppRole(appId,adminAddress,id('ADMIN'))).wait();
}

const secret = shopEnv.CLIENT_SECRET || token();
const store = openDatabase(fileURLToPath(new URL('server/data/local-demo.db',root)));
try {
  const client = store.getClient(clientId);
  if (!client) store.createClient({clientId,name:'Cửa hàng mẫu',secretHash:sha256(secret),redirectUris:[callback],now:Date.now()});
  else if (client.secret_hash !== sha256(secret)) store.setClientSecret(clientId,sha256(secret),Date.now());
} finally { store.close(); }

await writeEnv('server/.env',{PORT:3001,PUBLIC_ORIGIN:portal,CHAIN_ID:31337,RPC_URL:rpc,REGISTRY_ADDRESS:address,REGISTRY_CACHE_MS:0,SESSION_SECRET:serverEnv.SESSION_SECRET || token(),DATABASE_PATH:'./data/local-demo.db',SIGNING_KEY_PATH:'./data/local-demo-key.pem',STATIC_DIR:'../dist',SHOP_URL:shop});
await writeEnv('demo-shop/.env.local',{PORTAL_ORIGIN:portal,SHOP_ORIGIN:shop,CLIENT_ID:clientId,CLIENT_SECRET:secret,TOKEN_ISSUER:portal,SHOP_SESSION_SECRET:shopEnv.SHOP_SESSION_SECRET || token()});
console.log('Đã cấu hình Registry local:',address);
console.log('Quản trị viên hệ thống và cửa hàng (ví thử #0):',adminAddress);
console.log('Dùng ví thử #1 để đăng ký danh tính lần đầu. Portal:',portal,'· Cửa hàng:',shop);
await provider.destroy();
