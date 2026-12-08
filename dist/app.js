import {display, dateTime, apiMessage, hasMessage} from './vi.js';
import { api, connect, authenticate, register, sendTransaction } from './api.js';
import { encodeCall, roleId } from './ethereum.js';
import { config } from './config.js';

const style=document.createElement('link');
style.rel='stylesheet'; style.href='/screens.css'; document.head.append(style);
const app=document.querySelector('#app'), landing=document.querySelector('#landing');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attrs=data=>Object.entries(data).map(([k,v])=>' data-'+k+'="'+esc(v)+'"').join('');
const action=(id,label,primary=false,data={})=>'<button type="button" data-act="'+id+'"'+attrs(data)+' class="'+(primary?'primary':'')+'">'+label+'</button>';
const link=(route,label)=>'<a href="#'+route+'">'+label+'</a>';
const panel=(html,cls='')=>'<section class="panel '+cls+'">'+html+'</section>';
const table=(heads,rows)=>rows.length?'<table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'<p>Chưa có bản ghi.</p>';
/** Như table() nhưng ô đã là HTML (tự escape dữ liệu khi tạo ô). */
const htmlTable=(heads,rows)=>rows.length?'<table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'<p>Chưa có bản ghi.</p>';
const ROLES=['USER','ADMIN','MODERATOR','EDITOR'];
let address='', needsRegistration=false, epoch=0;
let demo={role:'USER',signed:false,history:[]};
let admin={mode:'offline', apps:[]}, flash='';
function page(tag,title,html){
  app.innerHTML='<header><a href="/" class="brand">BlockAuth</a><nav aria-label="Điều hướng cổng xác thực">'+link('demo','Cửa hàng mẫu')+link('profile','Hồ sơ')+link('admin','Quản trị')+'</nav></header><article><span class="tag">'+esc(tag)+'</span><h1>'+esc(title)+'</h1>'+html+'<div role="status" aria-live="polite"></div></article>';
}
function status(msg){const el=app.querySelector('[role=status]');if(el)el.textContent=msg;}
function wallet(){
  page('Ví Ethereum','Kết nối ví của bạn',panel(address?'<p class="mono">'+esc(address)+'</p><p>'+ (needsRegistration?'Đăng ký danh tính này một lần trên mạng thử nghiệm, sau đó ký lại để đăng nhập.':'Kiểm tra tên miền và địa chỉ ví trong MetaMask trước khi ký. Ký thông điệp không mất phí gas.')+'</p>'+action(needsRegistration?'register':'sign',needsRegistration?'Đăng ký danh tính':'Ký thông điệp',true):'<p>Chọn tài khoản MetaMask để đăng nhập BlockAuth.</p>'+action('connect','Kết nối MetaMask',true)));
}
function adminPage(data){
  admin={mode:data.registry_mode, apps:data.apps};
  const chain=data.registry_mode==='chain';
  const intro=chain
    ?'<p>Đang đọc hợp đồng <span class="mono">'+esc(data.registry_address)+'</span> trên chain '+esc(data.chain_id)+'. Khóa ví, gán vai trò và đăng ký ứng dụng là giao dịch gửi từ ví quản trị trong MetaMask.</p>'
    :'<p class="warn">Chế độ offline: máy chủ chưa cấu hình hợp đồng. Khóa ví và gán vai trò được giả lập trên máy chủ để thử nghiệm.</p>';
  const users=data.users.map(u=>[
    '<span class="mono">'+esc(u.address)+'</span>', esc(display(u.status)), esc(dateTime(u.last_login)),
    u.status==='Active'?action('user-active','Khóa ví',false,{address:u.address,active:'0'})
      :u.status==='Disabled'?action('user-active','Mở khóa',false,{address:u.address,active:'1'}):''
  ]);
  const apps=data.apps.map(a=>{
    const oc=a.on_chain;
    const chainCell=!chain?'<span class="muted">Offline</span>':!oc?'<span class="warn">Không đọc được</span>'
      :oc.registered?'<span class="ok">Đã đăng ký</span>':'<span class="warn">Chưa đăng ký</span> '+action('app-chain','Đăng ký on-chain',true,{app:a.app_id});
    return [
      esc(display(a.name))+'<br><span class="muted">'+a.redirect_uris.map(esc).join('<br>')+'</span>',
      '<span class="mono">'+esc(a.client_id)+'</span><br><span class="muted mono">'+esc(a.app_id)+'</span>',
      esc(display(a.status)), chainCell,
      (a.status==='ACTIVE'?action('app-status','Khóa',false,{id:a.client_id,status:'DISABLED'}):action('app-status','Mở lại',false,{id:a.client_id,status:'ACTIVE'}))
        +action('app-secret','Cấp secret mới',false,{id:a.client_id})
    ];
  });
  const appOptions=data.apps.map(a=>'<option value="'+esc(a.client_id)+'">'+esc(display(a.name))+' · '+esc(a.client_id)+'</option>').join('');
  page('Quản trị viên hệ thống','Quản trị hệ thống',
    (flash?panel(flash,'notice'):'')
    +panel('<h2>Hợp đồng</h2>'+intro)
    +panel('<h2>Người dùng</h2>'+htmlTable(['Địa chỉ ví','Trạng thái','Đăng nhập gần nhất',''],users))
    +panel('<h2>Ứng dụng</h2>'+htmlTable(['Tên','Mã ứng dụng','Trạng thái','Trên hợp đồng',''],apps)
      +'<h2 class="spaced">Tạo ứng dụng mới</h2><form data-form="create-app"><label>Tên ứng dụng<input name="name" required maxlength="80" placeholder="Demo Shop"></label><label>Địa chỉ nhận kết quả (mỗi dòng một URL)<textarea name="redirect_uris" required placeholder="http://localhost:3000/callback"></textarea></label><div class="actions"><button class="primary" type="submit">Tạo ứng dụng</button></div></form>')
    +panel('<h2>Gán vai trò theo ứng dụng</h2>'+(data.apps.length?'<form data-form="set-role"><label>Ứng dụng<select name="client_id">'+appOptions+'</select></label><label>Địa chỉ ví<input name="address" required pattern="0x[0-9a-fA-F]{40}" placeholder="0x…"></label><label>Vai trò<select name="role">'+ROLES.map(r=>'<option value="'+r+'">'+esc(display(r))+'</option>').join('')+'</select></label><div class="actions"><button class="primary" type="submit">Lưu vai trò</button></div></form>':'<p>Hãy tạo ứng dụng trước.</p>'))
    +panel('<h2>Nhật ký đăng nhập</h2>'+table(['Địa chỉ ví','Ứng dụng','Kết quả','Thời điểm'],data.logs.map(x=>[x.address,display(x.name),display(x.result),dateTime(x.time)]))));
  flash='';
}
function secretNotice(title,app){
  return '<h2>'+esc(title)+'</h2><p>Lưu <strong>client_secret</strong> ngay bây giờ: BlockAuth chỉ hiện nó một lần và chỉ máy chủ website được dùng.</p>'
    +'<p>client_id: <span class="mono">'+esc(app.client_id)+'</span><br>client_secret: <span class="mono">'+esc(app.client_secret)+'</span>'
    +(app.app_id?'<br>app_id: <span class="mono">'+esc(app.app_id)+'</span>':'')+'</p>'
    +(admin.mode==='chain'&&app.app_id?'<p>Bước tiếp theo: đăng ký ứng dụng trên hợp đồng để ví đăng nhập được. '+action('app-chain','Đăng ký on-chain',true,{app:app.app_id})+'</p>':'');
}
async function render(){
  const seq=++epoch, route=location.hash.slice(1)||(['/authorize','/login'].includes(location.pathname.replace(/\/$/,''))?'wallet':'');
  landing.hidden=Boolean(route);app.hidden=!route;
  if(!route){document.title='BlockAuth';return;}
  scrollTo(0,0);
  if(route==='wallet') wallet();
  else if(route==='guide') page('Cách hoạt động','Đăng nhập bằng Ethereum',panel('<h2>1. Kết nối ví</h2><p>Chọn tài khoản trong MetaMask. Ví mới cần đăng ký danh tính một lần trên mạng thử nghiệm.</p><h2>2. Ký thông điệp</h2><p>Đọc tên miền, địa chỉ ví và thời hạn của thông điệp trong cửa sổ xác nhận.</p><h2>3. Xác minh danh tính</h2><p>Máy chủ xác minh chữ ký và đọc quyền của ví trên hợp đồng trước khi đưa bạn về ứng dụng.</p>'+link('wallet','Kết nối ví của bạn')));
  else if(route==='developers') page('Nhà phát triển','Tích hợp BlockAuth',panel('<h2>Gửi yêu cầu ủy quyền</h2><p>Đăng ký địa chỉ nhận kết quả với quản trị viên. Từ máy chủ ứng dụng, chuyển người dùng đến <code>/authorize</code> kèm mã ứng dụng, địa chỉ chuyển hướng đã đăng ký và giá trị state dùng một lần.</p><h2>Xử lý kết quả đăng nhập</h2><p>Kiểm tra state rồi gửi mã ủy quyền đến <code>POST /api/oauth/token</code> từ máy chủ của cửa hàng. Xác minh chữ ký và thời hạn của ID token trước khi tạo phiên.</p>'+link('demo','Khám phá cửa hàng')));
  else if(route==='demo'||route==='demo-admin'){
    const shop=config.shopUrl?'<a class="button" href="'+esc(config.shopUrl)+'">Mở cửa hàng tích hợp</a>':'';
    if(route==='demo-admin') page('Trải nghiệm mô phỏng · dữ liệu mẫu','Quản trị cửa hàng',panel(demo.signed&&demo.role==='ADMIN'?'<h2>Tổng quan cửa hàng</h2>'+table(['Bộ sưu tập','Trạng thái'],[['Thẻ kỹ thuật số','Đang mở'],['Ấn bản hội viên','Đang mở']]):'<h2>Truy cập bị từ chối</h2><p>Màn hình này chỉ dành cho quản trị viên đã đăng nhập trong phiên mô phỏng.</p>')+link('demo','Quay lại cửa hàng'));
    else page('Trải nghiệm mô phỏng · dữ liệu mẫu','Cửa hàng mẫu',panel(!demo.signed?'<h2>Khu vực thành viên</h2><p>Chọn vai trò để thử quyền truy cập của từng loại tài khoản.</p><div class="actions">'+action('sample-user','Thử vai trò người dùng',true)+action('sample-admin','Thử vai trò quản trị')+shop+'</div>':'<h2>Chào mừng bạn đến cửa hàng</h2><p>Vai trò đang mô phỏng: '+display(demo.role)+'.</p><div class="actions">'+link('demo-admin','Mở trang quản trị')+link('demo-profile','Hồ sơ mẫu')+action('sample-out','Đăng xuất')+'</div>')+panel('<h2>Đăng nhập bằng ví</h2><p>Dùng tài khoản MetaMask của bạn để xác thực với máy chủ BlockAuth.</p>'+link('wallet','Kết nối ví')));
  }
  else if(route==='demo-profile') page('Trải nghiệm mô phỏng · dữ liệu mẫu','Hồ sơ mẫu',panel(demo.signed?'<h2>Vai trò theo ứng dụng</h2>'+table(['Ứng dụng','Vai trò'],[['Cửa hàng mẫu',display(demo.role)]])+'<h2>Lịch sử đăng nhập</h2>'+table(['Ứng dụng','Thời điểm'],demo.history):'<p>Phiên trải nghiệm của bạn đã kết thúc.</p>')+link('demo','Quay lại cửa hàng'));
  else if(route==='profile'||route==='admin'){
    page('Cổng BlockAuth',route==='profile'?'Hồ sơ của bạn':'Quản trị hệ thống',panel('<p>Đang tải thông tin phiên…</p>'));
    try{
      const data=await api(route==='profile'?'/api/me':'/api/admin/overview');
      if(seq!==epoch)return;
      if(route==='profile')page('Danh tính ví','Hồ sơ của bạn',panel('<h2>Danh tính</h2><p class="mono">'+esc(data.address)+'</p><p>'+esc(display(data.status))+'</p>')+panel('<h2>Vai trò theo ứng dụng</h2>'+table(['Ứng dụng','Vai trò'],data.roles.map(x=>[display(x.name),display(x.role)])))+panel('<h2>Lịch sử đăng nhập</h2>'+table(['Ứng dụng','Thời điểm'],data.history.map(x=>[display(x.name),dateTime(x.time)])))+action('logout','Đăng xuất'));
      else adminPage(data);
    }catch(e){if(seq===epoch)page('Cổng BlockAuth',route==='profile'?'Hồ sơ của bạn':'Quản trị hệ thống',panel('<p>'+esc(e.message)+'</p>'+link('wallet','Đăng nhập bằng ví')));}
  }else page('BlockAuth','Không tìm thấy trang',panel('<a href="/">Về trang chủ</a>'));
  document.title=(app.querySelector('h1')?.textContent||'Cổng xác thực')+' · BlockAuth';
}
/** Ví quản trị dùng để gửi giao dịch (kết nối MetaMask nếu chưa). */
async function adminWallet(){ if(!address) address=await connect(); return address; }
async function chainTx(signature,args){ await sendTransaction(await adminWallet(), encodeCall(signature,args)); }
/** Thao tác của trang quản trị; trả về thông báo để hiện sau khi tải lại trang. */
async function adminAction(id,d,form){
  const chain=admin.mode==='chain';
  if(id==='user-active'){
    const active=d.active==='1';
    if(chain) await chainTx('setIdentityActive(address,bool)',[d.address,active]);
    else await api('/api/admin/dev/identities/'+encodeURIComponent(d.address),{active},'PUT');
    return active?'Đã mở khóa ví.':'Đã khóa ví. Ví này không đăng nhập được nữa.';
  }
  if(id==='app-status'){
    await api('/api/admin/apps/'+encodeURIComponent(d.id),{status:d.status},'PATCH');
    return d.status==='ACTIVE'?'Đã mở lại ứng dụng.':'Đã khóa ứng dụng.';
  }
  if(id==='app-secret'){
    if(!confirm('Secret cũ sẽ mất hiệu lực ngay. Cấp secret mới?')) return '';
    flash=secretNotice('Đã cấp client_secret mới',await api('/api/admin/apps/'+encodeURIComponent(d.id)+'/secret',{}));
    return 'Đã cấp secret mới.';
  }
  if(id==='app-chain'){
    const owner=await adminWallet();
    await chainTx('registerApp(bytes32,address)',[d.app,owner]);
    return 'Đã đăng ký ứng dụng trên hợp đồng.';
  }
  if(id==='create-app'){
    const redirect_uris=form.get('redirect_uris').split(/\s+/).filter(Boolean);
    flash=secretNotice('Đã tạo ứng dụng',await api('/api/admin/apps',{name:form.get('name'),redirect_uris}));
    return 'Đã tạo ứng dụng.';
  }
  if(id==='set-role'){
    const client_id=form.get('client_id'), user=form.get('address').trim(), role=form.get('role');
    const target=admin.apps.find(a=>a.client_id===client_id);
    if(!/^0x[0-9a-fA-F]{40}$/.test(user)) throw Error(apiMessage('INVALID_ADDRESS'));
    if(chain) await chainTx('setAppRole(bytes32,address,bytes32)',[target.app_id,user,roleId(role)]);
    else await api('/api/admin/dev/roles',{client_id,address:user,role},'PUT');
    return 'Đã gán vai trò '+display(role)+' trong '+display(target.name)+'. Vai trò mới có hiệu lực từ lần đăng nhập sau.';
  }
}
function errorText(err){
  if(hasMessage(err?.code)) return apiMessage(err.code);
  if(err instanceof TypeError) return 'Không kết nối được máy chủ. Hãy thử lại.';
  return err?.message || apiMessage();
}
app.addEventListener('submit',async e=>{
  const f=e.target.closest('form[data-form]');if(!f)return;
  e.preventDefault();
  const b=f.querySelector('button[type=submit]');b.disabled=true;status('Đang xử lý…');
  try{const msg=await adminAction(f.dataset.form,{},new FormData(f));await render();status(msg);}
  catch(err){status(errorText(err));}
  finally{b.disabled=false;}
});
app.addEventListener('click',async e=>{
  const b=e.target.closest('button[data-act]');if(!b)return;
  const seq=epoch,id=b.dataset.act;b.disabled=true;status('Đang xử lý…');
  try{
    if(id==='connect'){const a=await connect();if(seq!==epoch)return;address=a;wallet();}
    if(id==='sign'){
      const result=await authenticate(address);if(seq!==epoch)return;
      if(result.redirect_url){
        const requested=new URLSearchParams(location.search).get('redirect_uri');
        const target=new URL(result.redirect_url), expected=new URL(requested);
        if(!['https:','http:'].includes(target.protocol)||target.origin!==expected.origin||target.pathname!==expected.pathname)throw Error('Địa chỉ chuyển hướng do máy chủ trả về không hợp lệ.');
        location.assign(target.href);
      }else location.hash='profile';
    }
    if(id==='register'){await register(address);if(seq!==epoch)return;needsRegistration=false;wallet();status('Đã xác nhận giao dịch đăng ký. Hãy ký thông điệp để tiếp tục.');}
    if(id==='logout'){await api('/api/auth/logout',{});address='';location.assign('/');}
    if(id.startsWith('sample-')){
      demo.signed=id!=='sample-out';demo.role=id==='sample-admin'?'ADMIN':'USER';
      if(demo.signed)demo.history.unshift(['Cửa hàng mẫu',dateTime(Date.now())]);
      await render();
    }
    if(id.startsWith('user-')||id.startsWith('app-')){
      const msg=await adminAction(id,b.dataset);
      if(msg){await render();status(msg);}else status('');
    }
  }catch(err){if(seq!==epoch)return;if(err.code==='IDENTITY_NOT_REGISTERED'){needsRegistration=true;wallet();}status(errorText(err));}
  finally{b.disabled=false;}
});
function resetWallet(){address='';needsRegistration=false;if(location.hash==='#wallet'||location.pathname==='/authorize')render();}
window.ethereum?.on?.('accountsChanged',resetWallet);
window.ethereum?.on?.('chainChanged',()=>{if(address)resetWallet();});
window.addEventListener('hashchange',render);render();
