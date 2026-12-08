// Kiểm tra bản build dist/ethereum.js mà trình duyệt thật sự tải.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checksumAddress, selector, encodeCall, roleId, keccakHex, registerSelector } from '../../dist/ethereum.js';

test('EIP-55 checksum (vector from the EIP)', () => {
  assert.equal(checksumAddress('0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed'), '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed');
  assert.throws(() => checksumAddress('0x123'));
});

test('selectors match the BlockAuthRegistry ABI', () => {
  assert.equal(selector('transfer(address,uint256)'), '0xa9059cbb');
  assert.equal(registerSelector, selector('registerIdentity()'));
  assert.equal(keccakHex(''), '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
});

test('encodeCall pads address, bytes32 and bool words', () => {
  const a = '0x' + 'Ab'.repeat(20);
  const data = encodeCall('setIdentityActive(address,bool)', [a, true]);
  assert.equal(data, selector('setIdentityActive(address,bool)') + '0'.repeat(24) + 'ab'.repeat(20) + '0'.repeat(63) + '1');
  const app = keccakHex('ba_x');
  const role = encodeCall('setAppRole(bytes32,address,bytes32)', [app, a, roleId('ADMIN')]);
  assert.equal(role.length, 10 + 64 * 3);
  assert.equal(role.slice(-64), keccakHex('ADMIN').slice(2));
  assert.equal(roleId('USER'), '0x' + '0'.repeat(64));
  assert.throws(() => encodeCall('setIdentityActive(address,bool)', ['0x12', true]));
  assert.throws(() => encodeCall('registerApp(bytes32,address)', [app]));
});
