// Tiện ích Ethereum: keccak256, địa chỉ checksum (EIP-55), khôi phục địa chỉ từ chữ ký
// personal_sign (EIP-191) và mã hóa/giải mã ABI tối thiểu cho các lệnh eth_call.
import { keccak_256 } from '@noble/hashes/sha3.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';

const enc = new TextEncoder();
const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

export const toHex = (bytes) => Buffer.from(bytes).toString('hex');
export const fromHex = (hex) => Uint8Array.from(Buffer.from(hex.replace(/^0x/, ''), 'hex'));
export const utf8 = (s) => enc.encode(s);

export function keccakHex(data) {
  return '0x' + toHex(keccak_256(typeof data === 'string' ? utf8(data) : data));
}

export const isAddress = (a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);

export function toChecksumAddress(address) {
  if (!isAddress(address)) throw new Error('Invalid address');
  const raw = address.slice(2).toLowerCase();
  const digest = toHex(keccak_256(utf8(raw)));
  let out = '0x';
  for (let i = 0; i < 40; i++) out += parseInt(digest[i], 16) >= 8 ? raw[i].toUpperCase() : raw[i];
  return out;
}

/** Địa chỉ viết hoa/thường lẫn lộn phải đúng checksum EIP-55. */
export function isValidChecksum(address) {
  if (!isAddress(address)) return false;
  const body = address.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return true;
  return toChecksumAddress(address) === address;
}

/** Hash theo EIP-191 (personal_sign): keccak256("\x19Ethereum Signed Message:\n" + len + message). */
export function hashPersonalMessage(message) {
  const msg = utf8(message);
  const prefix = utf8(`\x19Ethereum Signed Message:\n${msg.length}`);
  const buf = new Uint8Array(prefix.length + msg.length);
  buf.set(prefix);
  buf.set(msg, prefix.length);
  return keccak_256(buf);
}

/** Trả về địa chỉ (checksum) đã ký `message` bằng personal_sign; ném lỗi nếu chữ ký sai định dạng. */
export function recoverPersonalSignAddress(message, signature) {
  if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signature)) {
    throw new Error('Signature must be 65 bytes hex');
  }
  const sig = fromHex(signature);
  let v = sig[64];
  if (v >= 27) v -= 27;
  if (v !== 0 && v !== 1) throw new Error('Invalid recovery id');
  const r = BigInt('0x' + toHex(sig.subarray(0, 32)));
  const s = BigInt('0x' + toHex(sig.subarray(32, 64)));
  if (r <= 0n || r >= SECP256K1_N || s <= 0n || s > SECP256K1_N / 2n) {
    throw new Error('Invalid signature values'); // chặn chữ ký high-s (EIP-2)
  }
  const pub = new secp256k1.Signature(r, s, v).recoverPublicKey(hashPersonalMessage(message)).toBytes(false);
  return toChecksumAddress('0x' + toHex(keccak_256(pub.subarray(1))).slice(-40));
}

// ---- ABI tối thiểu --------------------------------------------------------
export const selector = (signature) => keccakHex(signature).slice(0, 10);
export const encodeAddress = (a) => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
export const encodeBytes32 = (h) => h.replace(/^0x/, '').padEnd(64, '0');
export function decodeWords(data) {
  const hex = (data || '0x').replace(/^0x/, '');
  const words = [];
  for (let i = 0; i + 64 <= hex.length; i += 64) words.push(hex.slice(i, i + 64));
  return words;
}
export const wordToBool = (w) => BigInt('0x' + w) !== 0n;
export const wordToBigInt = (w) => BigInt('0x' + w);

/** appId trên smart contract = keccak256(client_id). */
export const appIdFor = (clientId) => keccakHex(clientId);
