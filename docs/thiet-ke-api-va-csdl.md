# Thiết kế API và cơ sở dữ liệu — BlockAuth Server

Người phụ trách: Ngô Xuân Hậu (hạng mục 8). Mã nguồn: thư mục [`server/`](../server).

BlockAuth Server phục vụ cùng một origin với BlockAuth Portal (thư mục `dist/`), mặc định `http://localhost:3001`. Giao diện gọi API bằng đường dẫn tương đối (`/api/...`), nên không cần cấu hình CORS.

## 1. Danh sách API

| Phương thức | Đường dẫn | Ai gọi | Xác thực | Mô tả |
| --- | --- | --- | --- | --- |
| GET | `/config.js` | Portal | — | Cấu hình công khai sinh từ `.env`: `chainId`, `registry`, `shopUrl`, `registryMode` (thay file tĩnh `dist/config.js`) |
| GET | `/api/auth/nonce` | Portal | — | Cấp nonce SIWE (24 ký tự chữ-số, hết hạn 5 phút, dùng 1 lần) |
| POST | `/api/auth/verify` | Portal | Origin = Portal | Xác minh thông điệp SIWE + chữ ký; tạo phiên; nếu có `client_id` thì trả `redirect_url` chứa mã ủy quyền |
| POST | `/api/auth/logout` | Portal | Cookie phiên, Origin | Thu hồi phiên |
| GET | `/api/me` | Portal | Cookie phiên | Hồ sơ: địa chỉ, trạng thái danh tính, vai trò theo ứng dụng, lịch sử đăng nhập |
| GET | `/api/admin/overview` | Portal (admin) | Cookie phiên + ADMIN | Chế độ registry, người dùng, ứng dụng (kèm `on_chain` từ `getApp`), nhật ký đăng nhập |
| GET | `/api/admin/apps` | Portal (admin) | Cookie phiên + ADMIN | Danh sách ứng dụng tích hợp |
| POST | `/api/admin/apps` | Portal (admin) | Cookie phiên + ADMIN, Origin | Tạo ứng dụng, trả `client_secret` **một lần duy nhất** |
| PATCH | `/api/admin/apps/:client_id` | Portal (admin) | Cookie phiên + ADMIN, Origin | Đổi tên, `redirect_uris`, `status` (`ACTIVE`/`DISABLED`) |
| POST | `/api/admin/apps/:client_id/secret` | Portal (admin) | Cookie phiên + ADMIN, Origin | Cấp `client_secret` mới, secret cũ mất hiệu lực ngay |
| PUT | `/api/admin/dev/identities/:address` | Portal (admin) | Chỉ chế độ offline | Giả lập `registered` / `active` khi chưa có hợp đồng |
| PUT | `/api/admin/dev/roles` | Portal (admin) | Chỉ chế độ offline | Giả lập vai trò `{ client_id, address, role }` |
| GET | `/authorize` | Trình duyệt (website chuyển hướng tới) | — | Kiểm tra `client_id`, `redirect_uri`, `state` rồi mới hiện trang ký ví |
| POST | `/api/oauth/token` | Máy chủ website | `client_secret` (Basic hoặc trong body) | Đổi mã ủy quyền lấy `id_token` + `access_token` (JWT ES256) |
| GET | `/api/oauth/userinfo` | Máy chủ website | `Bearer access_token` | Địa chỉ ví và vai trò |
| GET | `/.well-known/jwks.json` | Website | — | Khóa công khai để kiểm tra chữ ký token |
| GET | `/.well-known/openid-configuration` | Website | — | Mô tả các endpoint (chuẩn OpenID Discovery) |

### Định dạng lỗi

- API của Portal trả `{ "code": "...", "message": "..." }`. Giao diện (`dist/api.js`) hiển thị `message` và dùng `code` để xử lý, ví dụ `IDENTITY_NOT_REGISTERED` thì hiện nút đăng ký danh tính.
- API OAuth (`/api/oauth/*`) trả theo chuẩn RFC 6749: `{ "error": "invalid_grant", "error_description": "..." }`.

| Mã | HTTP | Ý nghĩa |
| --- | --- | --- |
| `INVALID_MESSAGE` | 400 | Thông điệp SIWE sai định dạng |
| `DOMAIN_MISMATCH` | 400 | Tên miền hoặc URI trong thông điệp không phải của BlockAuth (chống phishing) |
| `WRONG_CHAIN` | 400 | Chain ID khác `CHAIN_ID` |
| `MESSAGE_EXPIRED` / `MESSAGE_NOT_YET_VALID` | 400 | Thông điệp quá hạn / thời gian ở tương lai |
| `INVALID_NONCE` | 400 | Nonce không tồn tại, đã dùng hoặc hết hạn |
| `INVALID_SIGNATURE` | 400/401 | Chữ ký sai định dạng / không khớp địa chỉ |
| `IDENTITY_NOT_REGISTERED` | 403 | Ví chưa gọi `registerIdentity()` |
| `IDENTITY_DISABLED` | 403 | Quản trị viên đã khóa danh tính |
| `APP_DISABLED` / `APP_ACCESS_DENIED` | 403 | Ứng dụng bị khóa / `canLogin` trả về false |
| `INVALID_CLIENT`, `INVALID_REDIRECT_URI`, `INVALID_STATE` | 400 | Tham số `/authorize` không hợp lệ |
| `NOT_SIGNED_IN` / `NOT_ADMIN` | 401/403 | Chưa đăng nhập / ví không có ADMIN_ROLE |
| `BAD_ORIGIN` | 403 | Yêu cầu thay đổi trạng thái không đến từ Portal (chống CSRF) |
| `RATE_LIMITED` | 429 | Quá nhiều yêu cầu, có header `Retry-After` |
| `REGISTRY_UNAVAILABLE` | 503 | Không đọc được smart contract; hệ thống từ chối chứ không cho qua |

### Ví dụ

```http
POST /api/auth/verify
Origin: http://localhost:3001
Content-Type: application/json

{ "message": "localhost:3001 wants you to sign in with your Ethereum account:\n0x...\n\nDang nhap vao BlockAuth.\n\nURI: http://localhost:3001/authorize\nVersion: 1\nChain ID: 11155111\nNonce: XC7UlFoaIrqYGvpmtEad6E50\nIssued At: ...\nExpiration Time: ...",
  "signature": "0x...65 byte...",
  "client_id": "ba_xxx", "redirect_uri": "http://localhost:3000/callback", "state": "random-state" }

200 OK
Set-Cookie: ba_session=...; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600
{ "address": "0x...", "role": "USER", "redirect_url": "http://localhost:3000/callback?code=...&state=random-state" }
```

```http
POST /api/oauth/token
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code=...&redirect_uri=http://localhost:3000/callback

200 OK
Cache-Control: no-store
{ "token_type": "Bearer", "access_token": "eyJ...", "id_token": "eyJ...", "expires_in": 3600, "scope": "openid" }
```

Nội dung `id_token` sau khi giải mã:

```json
{ "iss": "http://localhost:3001", "sub": "0xAbC...", "aud": "ba_xxx", "iat": 1765000000, "exp": 1765003600,
  "auth_time": 1765000000, "wallet_address": "0xAbC...", "chain_id": 11155111, "role": "ADMIN" }
```

## 2. Giao diện smart contract mà máy chủ cần

Máy chủ chỉ gọi lệnh đọc (`eth_call`, không tốn gas) tới `REGISTRY_ADDRESS`. Hợp đồng [`BlockAuthRegistry`](../contracts/contracts/BlockAuthRegistry.sol) (Đỗ Minh Hiếu, xem [chương smart contract](hop-dong-thong-minh.md)) cung cấp các hàm sau:

| Hàm | Kết quả | Dùng khi |
| --- | --- | --- |
| `getIdentity(address)` | `(bool registered, bool active, uint64 registeredAt)` | Mỗi lần đăng nhập và trên trang hồ sơ |
| `canLogin(bytes32 appId, address user)` | `bool` | Khi đăng nhập vào ứng dụng và khi đổi mã lấy token |
| `getAppRole(bytes32 appId, address user)` | `bytes32` | Đưa vai trò vào ID token |
| `hasRole(bytes32 role, address)` | `bool` | Kiểm tra ADMIN (`keccak256("ADMIN_ROLE")` hoặc `DEFAULT_ADMIN_ROLE`) |
| `getApp(bytes32 appId)` | `(bool registered, bool active, address owner, uint64 registeredAt)` | Cột "Trên hợp đồng" ở trang Quản trị |

- `appId = keccak256(bytes(client_id))`. API tạo ứng dụng trả sẵn `app_id` để admin gọi `registerApp(app_id, owner)`.
- Vai trò `bytes32` có thể là `keccak256("ADMIN")` hoặc chuỗi `"ADMIN"` đệm số 0; giá trị `0x00…0` được hiểu là `USER`.
- Khi chưa deploy hợp đồng (để trống `REGISTRY_ADDRESS`), máy chủ chạy **chế độ offline**: mọi ví coi như đã đăng ký và đang hoạt động, admin lấy từ `ADMIN_ADDRESSES`.

## 3. Cơ sở dữ liệu (SQLite)

Dùng SQLite có sẵn trong Node.js (`node:sqlite`, Node ≥ 22.13), không cần cài máy chủ CSDL. File mặc định là `server/data/blockauth.db`, lược đồ ở [`server/src/schema.sql`](../server/src/schema.sql). Danh tính, trạng thái và vai trò không lưu ở đây mà nằm trên smart contract.

| Bảng | Cột chính | Mục đích |
| --- | --- | --- |
| `nonces` | `nonce` (PK), `expires_at`, `used_at` | Chống dùng lại chữ ký; đánh dấu đã dùng bằng một câu `UPDATE … WHERE used_at IS NULL` (atomic) |
| `clients` | `client_id` (PK), `name`, `secret_hash`, `redirect_uris` (JSON), `status` | Ứng dụng tích hợp; secret chỉ lưu SHA-256 |
| `auth_codes` | `code_hash` (PK), `client_id` (FK), `address`, `redirect_uri`, `role`, `expires_at`, `used_at` | Mã ủy quyền 60 giây, dùng 1 lần, chỉ lưu hash |
| `sessions` | `id` (PK), `address`, `expires_at`, `revoked_at` | Phiên Portal; đăng xuất thì thu hồi ngay |
| `users` | `address` (PK), `first_login_at`, `last_login_at` | Danh sách ví đã đăng nhập (trang quản trị) |
| `login_logs` | `id`, `address`, `client_id`, `result`, `ip`, `user_agent`, `created_at` | Nhật ký đăng nhập thành công và bị từ chối |
| `dev_identities`, `dev_roles` | | Chỉ dùng ở chế độ offline |

Nonce, mã ủy quyền và phiên đã hết hạn quá 1 ngày được xóa tự động mỗi 10 phút.
