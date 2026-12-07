import 'server-only';
import { cookies } from 'next/headers';
import { SignJWT,jwtVerify,createRemoteJWKSet } from 'jose';
export function settings(){
 const keys=['PORTAL_ORIGIN','SHOP_ORIGIN','CLIENT_ID','CLIENT_SECRET','TOKEN_ISSUER','SHOP_SESSION_SECRET'];
 for(const key of keys) if(!process.env[key])throw Error('Thiếu cấu hình '+key);
 const e=process.env;
 if(e.SHOP_SESSION_SECRET.length<32)throw Error('SHOP_SESSION_SECRET cần ít nhất 32 ký tự.');
 return {portal:e.PORTAL_ORIGIN,shop:e.SHOP_ORIGIN,client:e.CLIENT_ID,secret:e.CLIENT_SECRET,issuer:e.TOKEN_ISSUER,key:new TextEncoder().encode(e.SHOP_SESSION_SECRET)};
}
export const policy=(s,age)=>({httpOnly:true,secure:new URL(s.shop).protocol==='https:',sameSite:'lax',path:'/',maxAge:age});
const issuers = new Map();
export async function createSession(token,s){
 if (!issuers.has(s.issuer)) issuers.set(s.issuer,createRemoteJWKSet(new URL('/.well-known/jwks.json',s.issuer)));
 const key=issuers.get(s.issuer);
 const {payload}=await jwtVerify(token,key,{algorithms:['ES256'],issuer:s.issuer,audience:s.client,requiredClaims:['exp','sub','role','auth_time','wallet_address']});
 if(payload.typ==='at' || payload.wallet_address!==payload.sub || !/^0x[0-9a-f]{40}$/i.test(payload.sub)||!['USER','ADMIN'].includes(payload.role))throw Error('Danh tính không hợp lệ');
 const expiry=Math.min(payload.exp,Math.floor(Date.now()/1000)+3600);
 return new SignJWT({role:payload.role}).setSubject(payload.sub).setAudience('demo-shop').setProtectedHeader({alg:'HS256'}).setExpirationTime(expiry).sign(s.key);
}
export async function session(){
 const token=(await cookies()).get('shop_session')?.value;
 if(!token)return null;
 try{return (await jwtVerify(token,settings().key,{algorithms:['HS256'],audience:'demo-shop'})).payload;}catch{return null;}
}
