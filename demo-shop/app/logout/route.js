import {NextResponse} from 'next/server';
import {settings} from '../../lib/auth';
export async function POST(){
 const r=NextResponse.redirect(new URL('/',settings().shop),303);r.cookies.delete('shop_session');return r;
}
