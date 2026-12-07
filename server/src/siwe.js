// Phân tích và kiểm tra thông điệp Sign-In with Ethereum (EIP-4361).
import { isAddress, isValidChecksum } from './eth.js';

export class SiweError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const HEADER = /^(?<domain>[^\s/]+) wants you to sign in with your Ethereum account:$/;
const OPTIONAL = ['Expiration Time', 'Not Before', 'Request ID'];

/** Tách thông điệp SIWE thành các trường. Ném SiweError('INVALID_MESSAGE') nếu sai định dạng. */
export function parseSiweMessage(message) {
  const bad = (why) => new SiweError('INVALID_MESSAGE', `Invalid sign-in message: ${why}.`);
  if (typeof message !== 'string' || message.length > 4096) throw bad('missing or too long');
  const lines = message.split('\n');
  const head = HEADER.exec(lines[0] || '');
  if (!head) throw bad('header');
  const address = lines[1];
  if (!isAddress(address) || !isValidChecksum(address)) throw bad('address');
  if (lines[2] !== '') throw bad('blank line after address');

  let i = 3;
  let statement;
  if (lines[i] !== undefined && !lines[i].startsWith('URI: ')) {
    statement = lines[i];
    if (lines[i + 1] !== '') throw bad('blank line after statement');
    i += 2;
  }
  const take = (key, required = true) => {
    const prefix = `${key}: `;
    if (lines[i]?.startsWith(prefix)) return lines[i++].slice(prefix.length);
    if (required) throw bad(key);
    return undefined;
  };
  const fields = {
    domain: head.groups.domain,
    address,
    statement,
    uri: take('URI'),
    version: take('Version'),
    chainId: take('Chain ID'),
    nonce: take('Nonce'),
    issuedAt: take('Issued At'),
  };
  for (const key of OPTIONAL) {
    const v = take(key, false);
    if (v !== undefined) fields[key === 'Expiration Time' ? 'expirationTime' : key === 'Not Before' ? 'notBefore' : 'requestId'] = v;
  }
  if (lines[i] === 'Resources:') {
    fields.resources = [];
    i++;
    while (lines[i]?.startsWith('- ')) fields.resources.push(lines[i++].slice(2));
  }
  if (i !== lines.length) throw bad('unexpected trailing content');
  if (!/^[a-zA-Z0-9]{8,}$/.test(fields.nonce)) throw bad('nonce');
  if (!/^\d+$/.test(fields.chainId)) throw bad('chain id');
  for (const k of ['issuedAt', 'expirationTime', 'notBefore']) {
    if (fields[k] !== undefined && Number.isNaN(Date.parse(fields[k]))) throw bad(k);
  }
  return fields;
}

/**
 * Kiểm tra các ràng buộc của BlockAuth: đúng tên miền, đúng origin của URI, Version 1,
 * đúng chain ID, còn hạn. Nonce và chữ ký được kiểm tra ở nơi gọi.
 */
export function validateSiweFields(f, { host, origin, chainId, now, clockSkewMs, maxAgeMs }) {
  if (f.domain !== host) throw new SiweError('DOMAIN_MISMATCH', `This message was created for ${f.domain}, not ${host}.`);
  let uri;
  try { uri = new URL(f.uri); } catch { throw new SiweError('INVALID_MESSAGE', 'Invalid sign-in message: URI.'); }
  if (uri.origin !== origin) throw new SiweError('DOMAIN_MISMATCH', 'The URI in the message does not belong to BlockAuth.');
  if (f.version !== '1') throw new SiweError('INVALID_MESSAGE', 'Unsupported SIWE version.');
  if (Number(f.chainId) !== chainId) throw new SiweError('WRONG_CHAIN', `Sign in on chain ${chainId}.`);
  const issued = Date.parse(f.issuedAt);
  if (issued > now + clockSkewMs) throw new SiweError('MESSAGE_NOT_YET_VALID', 'The message was issued in the future. Check your clock.');
  if (issued < now - maxAgeMs - clockSkewMs) throw new SiweError('MESSAGE_EXPIRED', 'The sign-in message is too old. Try again.');
  if (f.expirationTime && Date.parse(f.expirationTime) <= now) throw new SiweError('MESSAGE_EXPIRED', 'The sign-in message has expired. Try again.');
  if (f.notBefore && Date.parse(f.notBefore) > now + clockSkewMs) throw new SiweError('MESSAGE_NOT_YET_VALID', 'The sign-in message is not valid yet.');
}
