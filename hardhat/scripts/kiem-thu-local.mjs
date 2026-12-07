// Kiểm thử luồng tích hợp local bằng ví thử; không cần private key của người dùng.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {parseEnv} from 'node:util';
import {JsonRpcProvider,Wallet,Contract,parseEther,id} from 'ethers';
import {siweMessage} from '../../server/test/helpers.js';
import {createPublicKey,verify} from 'node:crypto';

const portal = 'http://localhost:3001';
const shop = 'http://localhost:3000';
const provider = new JsonRpcProvider('http://127.0.0.1:8545');
const env = parseEnv(await readFile(new URL('../../server/.env',import.meta.url),'utf8'));
const shopEnv = parseEnv(await readFile(new URL('../../demo-shop/.env.local',import.meta.url),'utf8'));
if (BigInt(await provider.send('eth_chainId',[])) !== 31337n || env.CHAIN_ID !== '31337' || env.PUBLIC_ORIGIN !== portal || !env.REGISTRY_ADDRESS) throw Error('Cần cấu hình demo Hardhat 31337 trước khi kiểm thử.');
const owner = await provider.getSigner(0);
const user = Wallet.createRandom().connect(provider);
const registry = new Contract(env.REGISTRY_ADDRESS,[
  'function registerIdentity()', 'function setIdentityStatus(address,bool)',
  'function getIdentity(address) view returns(bool,bool,uint64)',
  'function getAppRole(bytes32,address) view returns(bytes32)',
  'function canLogin(bytes32,address) view returns(bool)'],owner);
const appId=id(shopEnv.CLIENT_ID);
const admin=await owner.getAddress();
const state=()=>randomBytes(24).toString('hex');
const params=()=>({client_id:shopEnv.CLIENT_ID,redirect_uri:shop+'/callback',state:state()});
const ok=text=>console.log('ĐẠT — '+text);

async function request(url, {body,cookie,origin}={}) {
  const headers = {};
  if (body) headers['content-type']='application/json';
  if (cookie) headers.cookie=cookie;
  if (origin) headers.origin=origin;
  const r=await fetch(url,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'manual'});
  const data=r.headers.get('content-type')?.includes('application/json') ? await r.json() : await r.text();
  return {status:r.status,data,headers:r.headers};
}
async function login(wallet,oauth){
  const {data} = await request(portal+'/api/auth/nonce');
  const message = siweMessage({host:new URL(portal).host,origin:portal,pathname:oauth?'/authorize':'/',address:await wallet.getAddress(),chainId:31337,nonce:data.nonce});
  const signature=await wallet.signMessage(message);
  return request(portal+'/api/auth/verify',{body:{message,signature,...oauth},origin:portal});
}
const passCookie=r=>r.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');
const oauth=params();
const before=await login(user,oauth);assert.equal(before.data.code,'IDENTITY_NOT_REGISTERED');
ok('API yêu cầu đăng ký cho ví mới');
await (await owner.sendTransaction({to:user.address,value:parseEther('0.02')})).wait();
const receipt=await (await registry.connect(user).registerIdentity()).wait();
assert.equal(receipt.status,1);assert.equal((await registry.getIdentity(user.address))[1],true);
assert.equal(await registry.canLogin(appId,user.address),true);
ok('Giao dịch đăng ký được xác nhận tại khối '+receipt.blockNumber+' · '+receipt.hash);
const signed=await login(user,oauth);assert.equal(signed.status,200);
const callback=new URL(signed.data.redirect_url);
assert.equal(callback.origin,shop);assert.equal(callback.searchParams.get('state'),oauth.state);assert.equal(signed.data.role,'USER');
ok('Đăng nhập SIWE và chuyển hướng đúng state cho USER');
const me=await request(portal+'/api/me',{cookie:passCookie(signed)});
assert.equal(me.data.registry_mode,'chain');assert.ok(me.data.history.length);assert.equal(me.data.address,user.address);
assert.ok(me.data.roles.some(x=>x.role==='USER'&&x.client_id===shopEnv.CLIENT_ID));
ok('Hồ sơ, vai trò theo ứng dụng, lịch sử đăng nhập lấy từ backend');
assert.equal((await request(portal+'/api/admin/overview',{cookie:passCookie(signed)})).status,403);
const adminLogin=await login(owner);assert.equal(adminLogin.status,200);
const over=await request(portal+'/api/admin/overview',{cookie:passCookie(adminLogin)});
assert.equal(over.status,200);assert.ok(over.data.users.some(x=>x.address===user.address));assert.ok(over.data.apps.length&&over.data.logs.length);
ok('Ví thường bị từ chối; ví quản trị đọc được danh sách ví, ứng dụng, nhật ký');
const grant={grant_type:'authorization_code',client_id:shopEnv.CLIENT_ID,client_secret:shopEnv.CLIENT_SECRET,redirect_uri:oauth.redirect_uri,code:callback.searchParams.get('code')};
const token=await request(portal+'/api/oauth/token',{body:grant});
assert.equal(token.status,200);
const [head,payload,sig]=token.data.id_token.split('.');
const header=JSON.parse(Buffer.from(head,'base64url'));
assert.equal(header.alg,'ES256');
const {data:{keys}}=await request(portal+'/.well-known/jwks.json');
const key=keys.find(k=>k.kid===header.kid);
assert.ok(verify('sha256',Buffer.from(head+'.'+payload),{key:createPublicKey({key,format:'jwk'}),dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url')));
const claims=JSON.parse(Buffer.from(payload,'base64url'));
assert.equal(claims.aud,shopEnv.CLIENT_ID);assert.equal(claims.iss,portal);assert.equal(claims.role,'USER');assert.equal(claims.sub,user.address);
ok('Mã ủy quyền được đổi thành ID token ES256; khóa JWKS xác minh được chữ ký');
const elevated=await login(owner,params());assert.equal(elevated.data.role,'ADMIN');
assert.equal(await registry.getAppRole(appId,admin),id('ADMIN'));
ok('Vai trò ADMIN trong phiên cửa hàng khớp với dữ liệu trên chuỗi');
await (await registry.setIdentityStatus(user.address,false)).wait();
assert.equal((await login(user)).data.code,'IDENTITY_DISABLED');
await (await registry.setIdentityStatus(user.address,true)).wait();
ok('Khóa danh tính thử nghiệm trên chuỗi chặn đăng nhập mới; đã mở lại ví thử');
await request(portal+'/api/auth/logout',{body:{},cookie:passCookie(signed),origin:portal});
assert.equal((await request(portal+'/api/me',{cookie:passCookie(signed)})).status,401);
ok('Đăng xuất làm hết hiệu lực phiên Portal');
if(process.argv.includes('--shop')){
  for (const [wallet,role] of [[user,'USER'],[owner,'ADMIN']]) {
    const begin=await request(shop+'/login');
    const authorize=new URL(begin.headers.get('location'));
    assert.equal(authorize.origin,portal);
    const verified=await login(wallet,Object.fromEntries(authorize.searchParams));
    assert.equal(verified.data.role,role);
    const done=await request(verified.data.redirect_url,{cookie:passCookie(begin)});
    assert.equal(new URL(done.headers.get('location')).search,'');
    const session=passCookie(done);
    assert.match(session,/shop_session=[^;]+/);
    const page=await request(shop+'/admin',{cookie:session});
    assert.match(page.data,role==='ADMIN'?/bộ sưu tập|quản trị cửa hàng|quản trị viên/i:/từ chối|quyền truy cập|quyền quản trị/i);
    ok('Ứng dụng Next.js nhận callback, tạo phiên và hiển thị trang quản trị đúng với '+role);
  }
}
await provider.destroy();
