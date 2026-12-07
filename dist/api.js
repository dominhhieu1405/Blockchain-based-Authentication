import { checksumAddress, registerSelector } from './ethereum.js';
import { config } from './config.js';
export async function api(path, body) {
  const response = await fetch(path, {
    credentials: 'same-origin', cache: 'no-store',
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : {'Content-Type':'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw Error('The BlockAuth API is unavailable. Try the interactive demo or connect the project API.');
  }
  const data = await response.json();
  if (!response.ok) throw Object.assign(Error(data.message || 'Request declined by BlockAuth.'), {code:data.code});
  return data;
}
export async function connect() {
  if (!window.ethereum) throw Error('Open this page in a browser with MetaMask enabled, then try again.');
  const p = window.ethereum;
  const [address] = await p.request({method:'eth_requestAccounts'});
  if (!/^0x[0-9a-f]{40}$/i.test(address)) throw Error('No wallet account selected.');
  if (Number(await p.request({method:'eth_chainId'})) !== config.chainId)
    await p.request({method:'wallet_switchEthereumChain', params:[{chainId:'0x'+config.chainId.toString(16)}]});
  return checksumAddress(address);
}
export async function authenticate(address) {
  const {nonce} = await api('/api/auth/nonce');
  if (!/^[a-zA-Z0-9]{8,}$/.test(nonce || '')) throw Error('Invalid sign-in challenge. Request a new nonce.');
  const now = Date.now();
  const message = location.host+' wants you to sign in with your Ethereum account:\n'+address+'\n\nSign in to BlockAuth.\n\nURI: '+location.origin+location.pathname+'\nVersion: 1\nChain ID: '+config.chainId+'\nNonce: '+nonce+'\nIssued At: '+new Date(now).toISOString()+'\nExpiration Time: '+new Date(now+300000).toISOString();
  const hex = '0x'+Array.from(new TextEncoder().encode(message), b=>b.toString(16).padStart(2,'0')).join('');
  const signature = await window.ethereum.request({method:'personal_sign',params:[hex,address]});
  const params = new URLSearchParams(location.search);
  return api('/api/auth/verify',{message,signature,...Object.fromEntries(['client_id','state','redirect_uri'].filter(k=>params.has(k)).map(k=>[k,params.get(k)]))});
}
export async function register(address) {
  if (!/^0x[0-9a-f]{40}$/i.test(config.registry) || !/^0x[0-9a-f]{8}$/i.test(registerSelector))
    throw Error('Configure the deployed BlockAuthRegistry address and registerIdentity selector first.');
  const p = window.ethereum;
  if (Number(await p.request({method:'eth_chainId'}))!==config.chainId) throw Error('Switch back to the configured test network.');
  const hash = await p.request({method:'eth_sendTransaction',params:[{from:address,to:config.registry,data:registerSelector}]});
  for (let attempt=0; attempt<75; attempt++) {
    const receipt=await p.request({method:'eth_getTransactionReceipt',params:[hash]});
    if(receipt) {
      if(Number(receipt.status)!==1) throw Error('Registration transaction reverted.');
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,2000));
  }
  throw Error('Confirmation is still pending. Check MetaMask activity before trying again.');
}
