import {randomBytes} from 'node:crypto';
import {NextResponse} from 'next/server';
import {settings,policy} from '../../lib/auth';
export async function GET(){
 const s=settings(),state=randomBytes(32).toString('hex'),target=new URL('/authorize',s.portal);
 target.search=new URLSearchParams({client_id:s.client,redirect_uri:new URL('/callback',s.shop).href,state,response_type:'code'}).toString();
 const r=NextResponse.redirect(target);r.cookies.set('shop_state',state,policy(s,300));return r;
}
