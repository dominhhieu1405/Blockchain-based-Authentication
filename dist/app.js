import { api, connect, authenticate, register } from './api.js';
import { config } from './config.js';

const style=document.createElement('link');
style.rel='stylesheet'; style.href='/screens.css'; document.head.append(style);
const app=document.querySelector('#app'), landing=document.querySelector('#landing');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const action=(id,label,primary=false)=>'<button data-act="'+id+'" class="'+(primary?'primary':'')+'">'+label+'</button>';
const link=(route,label)=>'<a href="#'+route+'">'+label+'</a>';
const panel=html=>'<section class="panel">'+html+'</section>';
const table=(heads,rows)=>rows.length?'<table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'<p>No records yet.</p>';
let address='', needsRegistration=false, epoch=0;
let demo={role:'USER',signed:false,history:[]};
function page(tag,title,html){
  app.innerHTML='<header><a href="/" class="brand">BlockAuth</a><nav aria-label="Portal">'+link('demo','Demo Shop')+link('profile','Profile')+link('admin','Admin')+'</nav></header><article><span class="tag">'+esc(tag)+'</span><h1>'+esc(title)+'</h1>'+html+'<div role="status" aria-live="polite"></div></article>';
}
function status(msg){const el=app.querySelector('[role=status]');if(el)el.textContent=msg;}
function wallet(){
  page('Ethereum wallet','Connect your wallet',panel(address?'<p class="mono">'+esc(address)+'</p><p>'+ (needsRegistration?'Register this identity once on the test network, then sign in again.':'Review the sign-in message in MetaMask. Signing is gas-free.')+'</p>'+action(needsRegistration?'register':'sign',needsRegistration?'Register identity':'Sign message',true):'<p>Connect MetaMask to continue to BlockAuth.</p>'+action('connect','Connect MetaMask',true)));
}
async function render(){
  const seq=++epoch, route=location.hash.slice(1)||(['/authorize','/login'].includes(location.pathname.replace(/\/$/,''))?'wallet':'');
  landing.hidden=Boolean(route);app.hidden=!route;
  if(!route){document.title='BlockAuth';return;}
  scrollTo(0,0);
  if(route==='wallet') wallet();
  else if(route==='guide') page('How it works','Sign in with Ethereum',panel('<h2>1. Connect wallet</h2><p>Select your account in MetaMask. New identities register once on the test network.</p><h2>2. Sign message</h2><p>Check the domain, address and expiration time in the wallet prompt.</p><h2>3. Verify identity</h2><p>The server verifies the signature and checks your application role before returning you to the app.</p>'+link('wallet','Connect your wallet')));
  else if(route==='developers') page('Developers','Integrate BlockAuth',panel('<h2>Start an authorization request</h2><p>Register your callback URL with the project administrator. Redirect from your server to <code>/authorize</code> with your client ID, the registered redirect URI and a single-use state value.</p><h2>Complete the callback</h2><p>Validate state, then exchange the code at <code>POST /api/oauth/token</code> on your server. Verify the ID token before creating the shop session.</p>'+link('demo','Explore Demo Shop')));
  else if(route==='demo'||route==='demo-admin'){
    const shop=config.shopUrl?'<a class="button" href="'+esc(config.shopUrl)+'">Open connected shop</a>':'';
    if(route==='demo-admin') page('Interactive demo · sample data','Shop administration',panel(demo.signed&&demo.role==='ADMIN'?'<h2>Store overview</h2>'+table(['Collection','Status'],[['Digital passes','Available'],['Member editions','Available']]):'<h2>Access denied</h2><p>This view requires a signed-in ADMIN in the demo.</p>')+link('demo','Return to Demo Shop'));
    else page('Interactive demo · sample data','Demo Shop',panel(!demo.signed?'<h2>Member access</h2><p>Choose a sample role to explore the shop experience.</p><div class="actions">'+action('sample-user','Preview as USER',true)+action('sample-admin','Preview as ADMIN')+shop+'</div>':'<h2>Welcome to Demo Shop</h2><p>Signed in as demo '+demo.role+'.</p><div class="actions">'+link('demo-admin','Open admin page')+link('demo-profile','Sample profile')+action('sample-out','Sign out')+'</div>')+panel('<h2>Wallet sign-in</h2><p>Use the connected project API and your own MetaMask account.</p>'+link('wallet','Connect Wallet')));
  }
  else if(route==='demo-profile') page('Interactive demo · sample data','Sample profile',panel(demo.signed?'<h2>Application roles</h2>'+table(['Application','Role'],[['Demo Shop',demo.role]])+'<h2>Login history</h2>'+table(['Application','Time'],demo.history):'<p>Your demo session has ended.</p>')+link('demo','Return to Demo Shop'));
  else if(route==='profile'||route==='admin'){
    page('BlockAuth portal',route==='profile'?'Your profile':'Administration',panel('<p>Loading session…</p>'));
    try{
      const data=await api(route==='profile'?'/api/me':'/api/admin/overview');
      if(seq!==epoch)return;
      if(route==='profile')page('Wallet identity','Your profile',panel('<h2>Identity</h2><p class="mono">'+esc(data.address)+'</p><p>'+esc(data.status)+'</p>')+panel('<h2>Application roles</h2>'+table(['Application','Role'],data.roles.map(x=>[x.name,x.role])))+panel('<h2>Login history</h2>'+table(['Application','Time'],data.history.map(x=>[x.name,x.time])))+action('logout','Sign out'));
      else page('System administrator','Administration',panel('<h2>Users</h2>'+table(['Address','Status'],data.users.map(x=>[x.address,x.status])))+panel('<h2>Applications</h2>'+table(['Name','Client ID','Status'],data.apps.map(x=>[x.name,x.client_id,x.status])))+panel('<h2>Login log</h2>'+table(['Address','Application','Time'],data.logs.map(x=>[x.address,x.name,x.time]))));
    }catch(e){if(seq===epoch)page('BlockAuth portal',route==='profile'?'Your profile':'Administration',panel('<p>'+esc(e.message)+'</p>'+link('wallet','Go to wallet sign-in')));}
  }else page('BlockAuth','Page unavailable',panel('<a href="/">Return to homepage</a>'));
  document.title=(app.querySelector('h1')?.textContent||'Portal')+' · BlockAuth';
}
app.addEventListener('click',async e=>{
  const b=e.target.closest('button[data-act]');if(!b)return;
  const seq=epoch,id=b.dataset.act;b.disabled=true;status('Please wait…');
  try{
    if(id==='connect'){const a=await connect();if(seq!==epoch)return;address=a;wallet();}
    if(id==='sign'){
      const result=await authenticate(address);if(seq!==epoch)return;
      if(result.code==='IDENTITY_NOT_REGISTERED'){needsRegistration=true;wallet();return;}
      if(result.redirect_url){
        const requested=new URLSearchParams(location.search).get('redirect_uri');
        const target=new URL(result.redirect_url), expected=new URL(requested);
        if(!['https:','http:'].includes(target.protocol)||target.origin!==expected.origin||target.pathname!==expected.pathname)throw Error('Invalid callback returned by the server.');
        location.assign(target.href);
      }else location.hash='profile';
    }
    if(id==='register'){await register(address);if(seq!==epoch)return;needsRegistration=false;wallet();status('Registration confirmed. Sign in to continue.');}
    if(id==='logout'){await api('/api/auth/logout',{});address='';location.assign('/');}
    if(id.startsWith('sample-')){
      demo.signed=id!=='sample-out';demo.role=id==='sample-admin'?'ADMIN':'USER';
      if(demo.signed)demo.history.unshift(['Demo Shop',new Date().toLocaleString()]);
      await render();
    }
  }catch(err){if(seq!==epoch)return;if(err.code==='IDENTITY_NOT_REGISTERED'){needsRegistration=true;wallet();}status(err.code===4001?'You cancelled the wallet request. You can try again.':err.message);}
  finally{b.disabled=false;}
});
function resetWallet(){address='';needsRegistration=false;if(location.hash==='#wallet'||location.pathname==='/authorize')render();}
window.ethereum?.on?.('accountsChanged',resetWallet);
window.ethereum?.on?.('chainChanged',()=>{if(address)resetWallet();});
window.addEventListener('hashchange',render);render();
