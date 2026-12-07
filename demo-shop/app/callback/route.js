import {NextResponse} from 'next/server';
import {settings,policy,createSession} from '../../lib/auth';
export async function GET(req){
 const s=settings(),q=req.nextUrl.searchParams;
 const home=new URL('/',s.shop);
 const r=NextResponse.redirect(home);r.cookies.delete('shop_state');
 try{
  const state=req.cookies.get('shop_state')?.value,code=q.get('code');
  if(!state||q.get('state')!==state||!code)throw Error();
  const response=await fetch(new URL('/api/oauth/token',s.portal),{method:'POST',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant_type:'authorization_code',code,redirect_uri:new URL('/callback',s.shop).href,client_id:s.client,client_secret:s.secret})});
  if(!response.ok)throw Error();
  const {id_token}=await response.json();
  r.cookies.set('shop_session',await createSession(id_token,s),policy(s,3600));
 }catch{home.searchParams.set('error','signin');r.headers.set('Location',home.href);}
 return r;
}
