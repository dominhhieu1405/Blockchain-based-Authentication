import {keccak_256} from '@noble/hashes/sha3';
import {bytesToHex,utf8ToBytes} from '@noble/hashes/utils';
const hash=text=>bytesToHex(keccak_256(utf8ToBytes(text)));
export function checksumAddress(value){
 const raw=value.slice(2).toLowerCase(),digest=hash(raw);
 return '0x'+Array.from(raw,(c,i)=>parseInt(digest[i],16)>=8?c.toUpperCase():c).join('');
}
export const registerSelector='0x'+hash('registerIdentity()').slice(0,8);
