// Mã nguồn của dist/ethereum.js (build bằng `npm run build` trong thư mục portal/).
// Trình duyệt không có sẵn keccak256 nên gói kèm @noble/hashes.
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

const hash = (text) => bytesToHex(keccak_256(utf8ToBytes(text)));
const ZERO32 = '0x' + '0'.repeat(64);

/** keccak256 của chuỗi UTF-8, dạng 0x + 64 hex. */
export const keccakHex = (text) => '0x' + hash(text);

/** Địa chỉ dạng checksum EIP-55. */
export function checksumAddress(value) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) throw Error('Địa chỉ ví không hợp lệ.');
  const raw = value.slice(2).toLowerCase(), digest = hash(raw);
  return '0x' + Array.from(raw, (c, i) => (parseInt(digest[i], 16) >= 8 ? c.toUpperCase() : c)).join('');
}

/** 4 byte đầu của keccak256(chữ ký hàm). */
export const selector = (signature) => '0x' + hash(signature).slice(0, 8);

const encoders = {
  address(v) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(v)) throw Error('Địa chỉ ví không hợp lệ.');
    return v.slice(2).toLowerCase().padStart(64, '0');
  },
  bytes32(v) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(v)) throw Error('Giá trị bytes32 không hợp lệ.');
    return v.slice(2).toLowerCase();
  },
  bool: (v) => (v ? '1' : '0').padStart(64, '0'),
};

/** Mã hóa calldata cho hàm chỉ nhận address / bytes32 / bool, ví dụ encodeCall('setIdentityActive(address,bool)', [a, false]). */
export function encodeCall(signature, args = []) {
  const types = signature.slice(signature.indexOf('(') + 1, -1).split(',').filter(Boolean);
  if (types.length !== args.length) throw Error(`${signature} cần ${types.length} tham số.`);
  return selector(signature) + types.map((t, i) => {
    if (!encoders[t]) throw Error(`Kiểu ${t} chưa được hỗ trợ.`);
    return encoders[t](args[i]);
  }).join('');
}

/** Vai trò theo ứng dụng trên BlockAuthRegistry: USER = 0x0, còn lại = keccak256(tên). */
export const roleId = (name) => (name === 'USER' ? ZERO32 : keccakHex(name));

/** Calldata của registerIdentity() (giữ tên cũ cho api.js). */
export const registerSelector = selector('registerIdentity()');
