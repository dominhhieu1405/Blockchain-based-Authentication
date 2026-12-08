// Đọc danh tính, trạng thái và vai trò từ smart contract BlockAuthRegistry (chỉ lệnh đọc eth_call,
// không tốn gas). Giao diện hợp đồng theo tài liệu dự án, mục "Smart contract":
//   getIdentity(address)            -> (bool registered, bool active, uint64 registeredAt)
//   canLogin(bytes32 appId, address) -> bool
//   getAppRole(bytes32 appId, address) -> bytes32
//   hasRole(bytes32 role, address)  -> bool   (OpenZeppelin AccessControl)
//   getApp(bytes32 appId)           -> (bool registered, bool active, address owner, uint64 registeredAt)
import {
  selector, encodeAddress, encodeBytes32, decodeWords, wordToBool, wordToBigInt, keccakHex, isAddress,
} from './eth.js';

export class RegistryUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.code = 'REGISTRY_UNAVAILABLE';
  }
}

export const ADMIN_ROLE = keccakHex('ADMIN_ROLE');
export const DEFAULT_ADMIN_ROLE = '0x' + '0'.repeat(64);
const KNOWN_ROLES = ['USER', 'ADMIN', 'MODERATOR', 'EDITOR'];

/** Đổi bytes32 vai trò thành chữ: chấp nhận cả keccak256("ADMIN") lẫn chuỗi ASCII "ADMIN" đệm số 0. */
export function decodeRole(word) {
  const hex = word.replace(/^0x/, '').toLowerCase();
  if (/^0+$/.test(hex)) return 'USER';
  for (const name of KNOWN_ROLES) if (keccakHex(name).slice(2) === hex) return name;
  const ascii = Buffer.from(hex, 'hex').toString('latin1').replace(/\0+$/, '');
  return /^[A-Z0-9_]{1,32}$/.test(ascii) ? ascii : 'CUSTOM_' + hex.slice(0, 8);
}

const SEL = {
  getIdentity: selector('getIdentity(address)'),
  canLogin: selector('canLogin(bytes32,address)'),
  getAppRole: selector('getAppRole(bytes32,address)'),
  hasRole: selector('hasRole(bytes32,address)'),
  getApp: selector('getApp(bytes32)'),
};

export class RpcRegistry {
  constructor({ rpcUrl, address, cacheMs = 5000, fetchImpl = fetch }) {
    if (!rpcUrl || !isAddress(address)) throw new Error('RpcRegistry needs RPC_URL and REGISTRY_ADDRESS');
    this.mode = 'chain';
    this.rpcUrl = rpcUrl;
    this.address = address;
    this.cacheMs = cacheMs;
    this.fetch = fetchImpl;
    this.cache = new Map();
    this.rpcId = 0;
  }

  async call(data) {
    const hit = this.cache.get(data);
    if (hit && hit.until > Date.now()) return hit.value;
    let res;
    try {
      res = await this.fetch(this.rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++this.rpcId, method: 'eth_call', params: [{ to: this.address, data }, 'latest'] }),
        signal: AbortSignal.timeout(8000),
      });
    } catch (e) {
      throw new RegistryUnavailableError(`Cannot reach the blockchain RPC: ${e.message}`);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error || typeof body.result !== 'string') {
      throw new RegistryUnavailableError(`Registry call failed: ${body.error?.message || res.status}`);
    }
    if (this.cacheMs > 0) this.cache.set(data, { value: body.result, until: Date.now() + this.cacheMs });
    return body.result;
  }

  async identity(user) {
    const w = decodeWords(await this.call(SEL.getIdentity + encodeAddress(user)));
    if (w.length < 3) throw new RegistryUnavailableError('Unexpected getIdentity() result');
    return { registered: wordToBool(w[0]), active: wordToBool(w[1]), registeredAt: Number(wordToBigInt(w[2])) };
  }

  async canLogin(appId, user) {
    const w = decodeWords(await this.call(SEL.canLogin + encodeBytes32(appId) + encodeAddress(user)));
    return w.length > 0 && wordToBool(w[0]);
  }

  async appRole(appId, user) {
    const w = decodeWords(await this.call(SEL.getAppRole + encodeBytes32(appId) + encodeAddress(user)));
    return w.length ? decodeRole(w[0]) : 'USER';
  }

  async isAdmin(user) {
    for (const role of [ADMIN_ROLE, DEFAULT_ADMIN_ROLE]) {
      const w = decodeWords(await this.call(SEL.hasRole + encodeBytes32(role) + encodeAddress(user)));
      if (w.length && wordToBool(w[0])) return true;
    }
    return false;
  }

  /** Trạng thái ứng dụng trên hợp đồng (dùng cho trang quản trị). */
  async appStatus(appId) {
    const w = decodeWords(await this.call(SEL.getApp + encodeBytes32(appId)));
    if (w.length < 4) throw new RegistryUnavailableError('Unexpected getApp() result');
    const owner = '0x' + w[2].slice(24);
    return { registered: wordToBool(w[0]), active: wordToBool(w[1]), owner: /^0x0+$/.test(owner) ? null : owner };
  }

  clearCache() { this.cache.clear(); }
}

/**
 * Chế độ offline (dev): dùng khi chưa deploy hợp đồng. Mọi ví mặc định đã đăng ký và đang hoạt động;
 * quản trị viên lấy từ ADMIN_ADDRESSES; có thể giả lập khóa ví / gán vai trò qua API /api/admin/dev/*.
 */
export class OfflineRegistry {
  constructor({ store, adminAddresses = [] }) {
    this.mode = 'offline';
    this.store = store;
    this.admins = new Set(adminAddresses.map((a) => a.toLowerCase()));
    this.appIdToClient = new Map();
  }

  async identity(user) {
    const row = this.store.getDevIdentity(user);
    return { registered: row ? !!row.registered : true, active: row ? !!row.active : true, registeredAt: 0 };
  }

  async canLogin(_appId, user) {
    const id = await this.identity(user);
    return id.registered && id.active; // trạng thái ứng dụng đã được máy chủ kiểm tra qua bảng clients
  }

  async appRole(appId, user) {
    const clientId = this.appIdToClient.get(appId.toLowerCase());
    return (clientId && this.store.getDevRole(clientId, user)) || 'USER';
  }

  async isAdmin(user) { return this.admins.has(user.toLowerCase()); }

  async appStatus() { return { registered: true, active: true, owner: null }; }

  /** Ghi nhớ client_id ứng với appId để tra vai trò giả lập. */
  remember(appId, clientId) { this.appIdToClient.set(appId.toLowerCase(), clientId); }

  clearCache() {}
}
