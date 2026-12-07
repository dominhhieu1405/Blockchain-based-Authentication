import {display, dateTime, apiMessage} from './vi.js';
import { api, connect, authenticate, register } from './api.js';
import { config } from './config.js';

const style=document.createElement('link');
style.rel='stylesheet'; style.href='/screens.css'; document.head.append(style);
const app=document.querySelector('#app'), landing=document.querySelector('#landing');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const action=(id,label,primary=false)=>'<button data-act="'+id+'" class="'+(primary?'primary':'')+'">'+label+'</button>';
const link=(route,label)=>'<a href="#'+route+'">'+label+'</a>';
const panel=html=>'<section class="panel">'+html+'</section>';
const table=(heads,rows)=>rows.length?'<table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'<p>Chưa có bản ghi.</p>';
let address='', needsRegistration=false, epoch=0;
let demo={role:'USER',signed:false,history:[]};
function page(tag,title,html){
  app.innerHTML='<header><a href="/" class="brand">BlockAuth</a><nav aria-label="Điều hướng cổng xác thực">'+link('demo','Cửa hàng mẫu')+link('profile','Hồ sơ')+link('admin','Quản trị')+'</nav></header><article><span class="tag">'+esc(tag)+'</span><h1>'+esc(title)+'</h1>'+html+'<div role="status" aria-live="polite"></div></article>';
}
function status(msg){const el=app.querySelector('[role=status]');if(el)el.textContent=msg;}
function wallet(){
  page('Ví Ethereum','Kết nối ví của bạn',panel(address?'<p class="mono">'+esc(address)+'</p><p>'+ (needsRegistration?'Đăng ký danh tính này một lần trên mạng thử nghiệm, sau đó ký lại để đăng nhập.':'Kiểm tra tên miền và địa chỉ ví trong MetaMask trước khi ký. Ký thông điệp không mất phí gas.')+'</p>'+action(needsRegistration?'register':'sign',needsRegistration?'Đăng ký danh tính':'Ký thông điệp',true):'<p>Chọn tài khoản MetaMask để đăng nhập BlockAuth.</p>'+action('connect','Kết nối MetaMask',true)));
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
      else page('Quản trị viên hệ thống','Quản trị hệ thống',panel('<h2>Người dùng</h2>'+table(['Địa chỉ ví','Trạng thái'],data.users.map(x=>[x.address,display(x.status)])))+panel('<h2>Ứng dụng</h2>'+table(['Tên','Mã ứng dụng','Trạng thái'],data.apps.map(x=>[display(x.name),x.client_id,display(x.status)])))+panel('<h2>Nhật ký đăng nhập</h2>'+table(['Địa chỉ ví','Ứng dụng','Kết quả','Thời điểm'],data.logs.map(x=>[x.address,display(x.name),display(x.result),dateTime(x.time)]))));
    }catch(e){if(seq===epoch)page('Cổng BlockAuth',route==='profile'?'Hồ sơ của bạn':'Quản trị hệ thống',panel('<p>'+esc(e.message)+'</p>'+link('wallet','Đăng nhập bằng ví')));}
  }else page('BlockAuth','Không tìm thấy trang',panel('<a href="/">Về trang chủ</a>'));
  document.title=(app.querySelector('h1')?.textContent||'Cổng xác thực')+' · BlockAuth';
}
app.addEventListener('click',async e=>{
  const b=e.target.closest('button[data-act]');if(!b)return;
  const seq=epoch,id=b.dataset.act;b.disabled=true;status('Đang xử lý…');
  try{
    if(id==='connect'){const a=await connect();if(seq!==epoch)return;address=a;wallet();}
    if(id==='sign'){
      const result=await authenticate(address);if(seq!==epoch)return;
      if(result.code==='IDENTITY_NOT_REGISTERED'){needsRegistration=true;wallet();return;}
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
  }catch(err){if(seq!==epoch)return;if(err.code==='IDENTITY_NOT_REGISTERED'){needsRegistration=true;wallet();}status(err.code ? apiMessage(err.code) : err instanceof TypeError ? 'Không kết nối được máy chủ. Hãy thử lại.' : err.message);}
  finally{b.disabled=false;}
});
function resetWallet(){address='';needsRegistration=false;if(location.hash==='#wallet'||location.pathname==='/authorize')render();}
window.ethereum?.on?.('accountsChanged',resetWallet);
window.ethereum?.on?.('chainChanged',()=>{if(address)resetWallet();});
window.addEventListener('hashchange',render);render();
