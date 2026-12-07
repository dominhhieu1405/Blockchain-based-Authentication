// Chạy sau khi khởi động bộ demo local. Ví thử dùng trình cung cấp EIP-1193 của bài test.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const portal = 'http://localhost:3001', shop = 'http://localhost:3000';
async function rpc(method,params=[]){
  const r=await fetch('http://127.0.0.1:8545',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  const data=await r.json();if(data.error)throw Error(data.error.message);return data.result;
}
assert.equal(Number(await rpc('eth_chainId')),31337);
const accounts=await rpc('eth_accounts');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox']});
const checked=[];
async function shot(page,name){
  if(!process.env.QA_IMAGES)return;
  await mkdir(process.env.QA_IMAGES,{recursive:true});
  await page.screenshot({path:process.env.QA_IMAGES+'/'+name+'.png'});
}
async function testRole(admin){
  const address=accounts[admin?0:1];
  const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'vi-VN'});
  const forwarded=new Set(['eth_chainId','eth_getTransactionReceipt']);
  await ctx.exposeBinding('localWallet',async ({frame},req)=>{
    assert.equal(new URL(frame.url()).origin,portal);
    if(req.method==='eth_requestAccounts')return [address];
    if(forwarded.has(req.method))return rpc(req.method,req.params);
    if(req.method==='personal_sign'){
      assert.equal(req.params[1].toLowerCase(),address.toLowerCase());
      return rpc('personal_sign',req.params);
    }
    if(req.method==='eth_sendTransaction'){
      const tx=req.params[0];
      assert.equal(tx.from.toLowerCase(),address.toLowerCase());
      const {registerSelector}=await import('../dist/ethereum.js');
      assert.equal(tx.data,registerSelector);
      assert.ok(!tx.value);
      return rpc(req.method,req.params);
    }
    throw Error('Phương thức chưa hỗ trợ trong ví thử');
  });
  await ctx.addInitScript(()=>Object.defineProperty(window,'ethereum',{value:{request:q=>window.localWallet(q),on(){}}}));
  const page=await ctx.newPage();
  const label=admin?'ADMIN':'USER';
  const click=(text)=>page.getByRole('button',{name:text,exact:true}).click({timeout:15000});
  await page.goto(shop);
  await page.getByRole('link',{name:'Đăng nhập bằng BlockAuth'}).click();
  await page.waitForURL('**/authorize?**');
  await click('Kết nối MetaMask');await click('Ký thông điệp');
  if(!admin){
    await Promise.race([page.getByRole('button',{name:'Đăng ký danh tính'}).waitFor(),page.waitForURL(shop+'/')]);
    const reg=page.getByRole('button',{name:'Đăng ký danh tính'});
    if(await reg.isVisible()){
      await shot(page,'02-dang-ky');await reg.click();
      await page.getByText('Đã xác nhận giao dịch đăng ký.',{exact:false}).waitFor();
      await click('Ký thông điệp');checked.push('Đăng ký danh tính bằng giao dịch Hardhat');
    }
  }
  await page.waitForURL(shop+'/',{timeout:25000});
  await page.getByText('Chào mừng bạn trở lại').waitFor();
  await shot(page,admin?'06-shop-admin':'03-shop-user');
  await page.getByRole('link',{name:'Quản trị cửa hàng'}).click();
  await page.getByRole('heading',{name:admin?'Quản trị cửa hàng':'Truy cập bị từ chối',exact:true}).waitFor();
  await shot(page,admin?'07-quan-tri-shop':'04-tu-choi');
  checked.push(label+' ký SIWE, nhận phiên cửa hàng, kiểm tra quyền /admin');
  await page.goto(portal+'/#profile');
  await page.getByRole('heading',{name:'Vai trò theo ứng dụng'}).waitFor();
  assert.ok((await page.locator('#app').innerText()).toLowerCase().includes(address.toLowerCase()));
  await shot(page,'05-ho-so-'+label);
  await page.getByRole('link',{name:'Quản trị',exact:true}).click();
  if(admin){
    await page.getByRole('heading',{name:'Nhật ký đăng nhập'}).waitFor();
    assert.ok(await page.locator('#app table').count()===3);
    await shot(page,'08-quan-tri-he-thong');
  }else await page.getByText('Ví này chưa có quyền quản trị hệ thống.').waitFor();
  checked.push(label+' kiểm tra hồ sơ, nhật ký và phân quyền hệ thống');
  await page.goto(shop);await click('Đăng xuất');await page.getByRole('link',{name:'Đăng nhập bằng BlockAuth'}).waitFor();
  await page.goto(portal+'/#profile');await click('Đăng xuất');await page.waitForURL(portal+'/');
  await page.goto(portal+'/#profile');await page.getByText('Hãy đăng nhập bằng ví để tiếp tục.').waitFor();
  checked.push(label+' đăng xuất khỏi cả hai phiên');
  await ctx.close();
}
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto(portal);await page.locator('#landing h1').waitFor();await shot(page,'01-trang-chu');
  for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:900});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Trang chủ tràn ngang ở '+width);
  }
  checked.push('Bố cục trang chủ tại 390, 768 và 1440 px');
  await page.goto(portal+'/#wallet');await page.getByRole('button',{name:'Kết nối MetaMask'}).click();
  await page.getByText('Hãy bật tiện ích MetaMask',{exact:false}).waitFor();
  checked.push('Thông báo tiếng Việt khi thiếu ví');
  await page.close();await testRole(false);await testRole(true);
  console.log(checked.map(x=>'ĐẠT · '+x).join('\n'));
}finally{await browser.close();}
