import { checksumAddress, registerSelector } from './ethereum.js';
import { config } from './config.js';
import { apiMessage, hasMessage } from './vi.js';
export async function api(path, body, method) {
  const response = await fetch(path, {
    credentials: 'same-origin', cache: 'no-store',
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: body === undefined ? {} : {'Content-Type':'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw Error('Chưa kết nối được máy chủ BlockAuth. Hãy mở bản trải nghiệm hoặc kiểm tra kết nối API.');
  }
  const data = await response.json();
  if (!response.ok) throw Object.assign(Error(hasMessage(data.code) ? apiMessage(data.code) : data.message || apiMessage()), {code:data.code});
  return data;
}
export async function connect() {
  if (!window.ethereum) throw Error('Hãy bật tiện ích MetaMask trong trình duyệt rồi thử lại.');
  const p = window.ethereum;
  const [address] = await p.request({method:'eth_requestAccounts'});
  if (!/^0x[0-9a-f]{40}$/i.test(address)) throw Error('Chưa chọn tài khoản ví.');
  if (Number(await p.request({method:'eth_chainId'})) !== config.chainId)
    await p.request({method:'wallet_switchEthereumChain', params:[{chainId:'0x'+config.chainId.toString(16)}]});
  return checksumAddress(address);
}
export async function authenticate(address) {
  const {nonce} = await api('/api/auth/nonce');
  if (!/^[a-zA-Z0-9]{8,}$/.test(nonce || '')) throw Error('Mã xác thực không hợp lệ. Hãy yêu cầu mã mới.');
  const now = Date.now();
  const message = location.host+' wants you to sign in with your Ethereum account:\n'+address+'\n\nDang nhap vao BlockAuth.\n\nURI: '+location.origin+location.pathname+'\nVersion: 1\nChain ID: '+config.chainId+'\nNonce: '+nonce+'\nIssued At: '+new Date(now).toISOString()+'\nExpiration Time: '+new Date(now+300000).toISOString();
  const hex = '0x'+Array.from(new TextEncoder().encode(message), b=>b.toString(16).padStart(2,'0')).join('');
  const signature = await window.ethereum.request({method:'personal_sign',params:[hex,address]});
  const params = new URLSearchParams(location.search);
  return api('/api/auth/verify',{message,signature,...Object.fromEntries(['client_id','state','redirect_uri'].filter(k=>params.has(k)).map(k=>[k,params.get(k)]))});
}
/** Gửi giao dịch tới BlockAuthRegistry từ ví đang kết nối và chờ được xác nhận. */
export async function sendTransaction(from, data) {
  if (!/^0x[0-9a-f]{40}$/i.test(config.registry))
    throw Error('Chưa cấu hình địa chỉ hợp đồng quản lý danh tính.');
  if (!window.ethereum) throw Error('Hãy bật tiện ích MetaMask trong trình duyệt rồi thử lại.');
  const p = window.ethereum;
  if (Number(await p.request({method:'eth_chainId'}))!==config.chainId) throw Error('Hãy chuyển về mạng thử nghiệm của dự án.');
  const hash = await p.request({method:'eth_sendTransaction',params:[{from,to:config.registry,data}]});
  for (let attempt=0; attempt<75; attempt++) {
    const receipt=await p.request({method:'eth_getTransactionReceipt',params:[hash]});
    if(receipt) {
      if(Number(receipt.status)!==1) throw Error('Giao dịch đã bị hợp đồng từ chối. Kiểm tra ví đang chọn có đủ quyền.');
      return hash;
    }
    await new Promise(resolve=>setTimeout(resolve,2000));
  }
  throw Error('Giao dịch đang chờ xác nhận. Kiểm tra lịch sử trong MetaMask trước khi gửi lại.');
}
export const register = address => sendTransaction(address, registerSelector);
