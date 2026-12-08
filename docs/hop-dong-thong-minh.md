# Chương: Smart contract BlockAuthRegistry

Người viết: Đỗ Minh Hiếu. Mã nguồn: [`contracts/contracts/BlockAuthRegistry.sol`](../contracts/contracts/BlockAuthRegistry.sol). Kiểm thử: [`contracts/test/BlockAuthRegistry.test.js`](../contracts/test/BlockAuthRegistry.test.js) và [`contracts/scripts/e2e.mjs`](../contracts/scripts/e2e.mjs).

## 1. Vai trò của hợp đồng

BlockAuthRegistry là **nguồn sự thật** của BlockAuth về bốn loại dữ liệu:
- Ví nào đã đăng ký danh tính.
- Danh tính nào đang hoạt động, danh tính nào đã bị khóa.
- Ứng dụng nào được phép dùng BlockAuth.
- Vai trò của từng ví trong từng ứng dụng.

Đưa những dữ liệu này lên chuỗi mang lại hai điều:
- Mọi thay đổi quyền đều là giao dịch công khai, có thể kiểm tra trên Etherscan qua các event.
- Không ai, kể cả người vận hành máy chủ, có thể sửa quyền mà không có chữ ký của ví quản trị.

Máy chủ BlockAuth chỉ **đọc** hợp đồng (`eth_call`, không tốn gas) mỗi khi có người đăng nhập. Dữ liệu cần thay đổi nhanh hoặc phải giữ bí mật vẫn nằm off-chain trong SQLite: nonce, mã ủy quyền, phiên, `client_secret`.

## 2. Thiết kế

- Viết bằng Solidity 0.8.20 (có sẵn kiểm tra tràn số).
- Kế thừa `AccessControl` của OpenZeppelin 5.
- Lỗi dùng custom error, rẻ gas hơn chuỗi `require`.

### 2.1. Dữ liệu

| Biến | Kiểu | Ý nghĩa |
| --- | --- | --- |
| `_identities` | `address => Identity{registered, active, registeredAt}` | Danh tính của ví |
| `_apps` | `bytes32 => App{owner, active, registeredAt}` | Ứng dụng; `owner == 0` nghĩa là chưa đăng ký |
| `_appRoles` | `bytes32 => address => bytes32` | Vai trò của ví trong ứng dụng; `0x0` = USER |
| `_appBlocked` | `bytes32 => address => bool` | Ví bị riêng ứng dụng này chặn |
| `identityCount`, `appCount` | `uint256` | Thống kê |

`appId = keccak256(bytes(client_id))`. Máy chủ tính sẵn giá trị này khi admin tạo ứng dụng (trường `app_id`). Nhờ vậy `client_id` (dữ liệu off-chain) gắn với hợp đồng mà không phải lưu chuỗi trên chuỗi.

Vai trò theo ứng dụng là `bytes32`. Hằng số trong hợp đồng: `ROLE_ADMIN = keccak256("ADMIN")`, `ROLE_MODERATOR`, `ROLE_EDITOR`; `0x0` là `ROLE_USER`. Máy chủ đổi các giá trị này về tên vai trò để ghi vào ID token.

### 2.2. Phân quyền

| Ai | Được làm gì |
| --- | --- |
| Mọi ví | `registerIdentity()` cho chính mình, một lần |
| `ADMIN_ROLE` (quản trị hệ thống) | Khóa/mở danh tính (`setIdentityActive`), đăng ký ứng dụng (`registerApp`), quản lý mọi ứng dụng |
| Chủ ứng dụng (`owner`) | Trong ứng dụng của mình: bật/tắt, gán vai trò, chặn ví, chuyển quyền sở hữu |
| `DEFAULT_ADMIN_ROLE` | Cấp và thu hồi `ADMIN_ROLE` (`grantRole` / `revokeRole`) |

Ví deploy hợp đồng (hoặc `ADMIN_ADDRESS`) nhận cả `DEFAULT_ADMIN_ROLE` và `ADMIN_ROLE`. Người giữ `ADMIN_ROLE` không tự cấp quyền cho ví khác được. Tách như vậy để khi một ví quản trị bị lộ, kẻ tấn công không thể nhân bản quyền ra các ví khác.

### 2.3. Các hàm

| Hàm | Loại | Ai gọi |
| --- | --- | --- |
| `registerIdentity()` | ghi | Người dùng, nút "Đăng ký danh tính" trên Portal |
| `setIdentityActive(address, bool)` | ghi | Admin, nút "Khóa ví" / "Mở khóa" trên trang Quản trị |
| `registerApp(bytes32 appId, address owner)` | ghi | Admin, nút "Đăng ký on-chain" |
| `setAppActive(bytes32, bool)`, `transferAppOwnership(bytes32, address)` | ghi | Chủ ứng dụng hoặc admin |
| `setAppRole(bytes32, address, bytes32)` | ghi | Form "Gán vai trò" trên trang Quản trị |
| `setAppAccess(bytes32, address, bool)` | ghi | Chặn hoặc cho phép lại một ví trong riêng một ứng dụng |
| `getIdentity(address)` | đọc | Máy chủ, mỗi lần đăng nhập |
| `canLogin(bytes32, address)` | đọc | Máy chủ, khi đăng nhập vào ứng dụng và khi đổi mã lấy token |
| `getAppRole(bytes32, address)` | đọc | Máy chủ, để ghi `role` vào ID token |
| `hasRole(bytes32, address)` | đọc | Máy chủ, để kiểm tra quyền vào trang Quản trị |
| `getApp(bytes32)` | đọc | Trang Quản trị, để hiện cột "Trên hợp đồng" |

`canLogin(appId, user)` chỉ trả `true` khi cả năm điều kiện đều đúng:
1. Danh tính đã đăng ký.
2. Danh tính đang hoạt động.
3. Ứng dụng đã đăng ký.
4. Ứng dụng đang hoạt động.
5. Ví không bị ứng dụng chặn.

### 2.4. Event

Event giúp tra lại lịch sử thay đổi quyền trên Etherscan:
- `IdentityRegistered`
- `IdentityStatusChanged`
- `AppRegistered`
- `AppStatusChanged`
- `AppOwnerChanged`
- `AppRoleChanged`
- `AppAccessChanged`

Mỗi event ghi cả ví đã thực hiện thay đổi (`by`).

## 3. Giao dịch được gửi từ đâu

Portal tự mã hóa calldata bằng `encodeCall` trong [`portal/src/ethereum.js`](../portal/src/ethereum.js) (selector = 4 byte đầu của keccak256, các tham số đệm đủ 32 byte). Sau đó Portal gửi bằng `eth_sendTransaction` qua MetaMask và chờ receipt. Portal không cần ethers.js nên trang nhẹ và CSP `script-src 'self'` giữ nguyên.

Địa chỉ hợp đồng và chain ID lấy từ `/config.js` do máy chủ sinh từ `.env`. Vì vậy Portal và máy chủ luôn dùng cùng một hợp đồng.

## 4. Kiểm thử

**Kiểm thử hợp đồng** (`cd contracts && npm test`, 17 test, Hardhat network):
- **Triển khai:** cấp đúng vai trò; từ chối admin `0x0`; hằng số vai trò; selector khớp với ABI mà máy chủ và Portal gọi.
- **Danh tính:**
  - Đăng ký một lần và ghi thời điểm.
  - Chỉ `ADMIN_ROLE` khóa hoặc mở được.
  - Không khóa được ví chưa đăng ký.
  - Ví bị khóa không tự mở được bằng cách đăng ký lại.
- **Ứng dụng:**
  - Chỉ admin đăng ký được; từ chối trùng lặp, `appId = 0` và chủ `0x0`.
  - Chủ ứng dụng hoặc admin quản lý được, người lạ thì không.
  - Chuyển quyền sở hữu thì chủ cũ mất quyền.
- **Vai trò và `canLogin`:**
  - Vai trò mặc định là USER và tách riêng theo ứng dụng.
  - `canLogin` đủ năm điều kiện ở mục 2.3.
  - Chặn ở một ứng dụng không ảnh hưởng ứng dụng khác.
- **Quản trị:** `DEFAULT_ADMIN_ROLE` cấp và thu hồi được `ADMIN_ROLE`; người giữ `ADMIN_ROLE` không tự cấp quyền được.

**Kiểm thử đầu-cuối** (`npm run e2e`, 12 bước). Script khởi động một Hardhat node thật và deploy hợp đồng. Sau đó BlockAuth Server chạy ở chế độ on-chain và Demo Shop chạy với ứng dụng vừa tạo. Ví ký thông điệp bằng `ethers.Wallet.signMessage`, cùng chuẩn EIP-191 với MetaMask, và các giao dịch dùng chính calldata do `dist/ethereum.js` tạo. Các tình huống được kiểm tra:
- ví chưa đăng ký bị từ chối;
- admin đăng ký danh tính rồi vào trang quản trị;
- ví thường bị chặn ở API quản trị;
- ứng dụng chưa đăng ký on-chain thì đăng nhập bị từ chối (`APP_ACCESS_DENIED`);
- `registerApp` rồi đăng nhập Demo Shop, có ID token với vai trò USER;
- gán vai trò ADMIN on-chain thì ví vào được `/admin` của cửa hàng;
- khóa ví thì đăng nhập bị từ chối, mở lại thì đăng nhập được;
- ví bị chặn sau khi đã nhận mã thì đổi token thất bại;
- ví thường không sửa được vai trò.

Ngoài ra, toàn bộ luồng trên đã được thử bằng trình duyệt thật trên chain local, gồm:
1. Kết nối ví và đăng ký danh tính.
2. Ký thông điệp và đăng nhập.
3. Tạo ứng dụng và bấm "Đăng ký on-chain".
4. Đăng nhập Demo Shop.
5. Gán vai trò và vào trang quản trị cửa hàng.
6. Đăng xuất.

## 5. Hạn chế

- Ví mất private key không chuyển được danh tính sang ví mới. Admin chỉ có thể khóa ví cũ.
- Vai trò được ghi vào ID token lúc đăng nhập. Đổi vai trò on-chain chỉ có hiệu lực ở lần đăng nhập sau, hoặc khi token hết hạn sau 1 giờ.
- Hợp đồng không nâng cấp được (không dùng proxy). Muốn sửa logic thì phải deploy hợp đồng mới và đăng ký lại dữ liệu.
