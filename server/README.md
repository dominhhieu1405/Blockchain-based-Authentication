# BlockAuth Server

Máy chủ xác thực của BlockAuth:
- Đăng nhập bằng ví theo chuẩn Sign-In with Ethereum (EIP-4361).
- Luồng OAuth 2.0 Authorization Code cho website tích hợp, phát ID token dạng JWT ES256.
- Đọc danh tính, trạng thái và vai trò từ smart contract BlockAuthRegistry.
- Phục vụ luôn giao diện BlockAuth Portal trong thư mục `../dist`.

Thiết kế API và CSDL: [`docs/thiet-ke-api-va-csdl.md`](../docs/thiet-ke-api-va-csdl.md).

## Chạy

Yêu cầu Node.js 22.13 trở lên (khuyên dùng 24+).

```bash
cd server
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
npm start                   # http://localhost:3001
npm test                    # 31 kiểm thử tự động
```

Mở http://localhost:3001 để vào Portal.

Khi **chưa có địa chỉ smart contract**, để trống `REGISTRY_ADDRESS`, máy chủ sẽ chạy chế độ offline:
- Mọi ví coi như đã đăng ký và đang hoạt động.
- Điền địa chỉ ví MetaMask của mình vào `ADMIN_ADDRESSES` để vào được trang quản trị.

Khi Hiếu deploy xong BlockAuthRegistry, điền `REGISTRY_ADDRESS` và `RPC_URL` (Sepolia, hoặc `http://127.0.0.1:8545` với `CHAIN_ID=31337` nếu chạy Hardhat local) rồi khởi động lại.

## Biến môi trường

Xem [`.env.example`](.env.example). Hai biến bắt buộc khi chạy thật:
- `SESSION_SECRET`: ít nhất 32 ký tự.
- `PUBLIC_ORIGIN`: phải đúng địa chỉ người dùng mở trên trình duyệt, vì thông điệp SIWE bị kiểm tra theo tên miền này.

## Tích hợp vào website (Demo Shop)

1. Admin tạo ứng dụng: `POST /api/admin/apps { "name": "Demo Shop", "redirect_uris": ["http://localhost:3000/callback"] }`.
   - Lưu lại `client_id` và `client_secret` (secret chỉ hiện một lần).
   - Gọi `registerApp(app_id, owner)` trên hợp đồng.
2. Khi người dùng bấm "Đăng nhập bằng BlockAuth", máy chủ website tạo `state` ngẫu nhiên, lưu vào cookie, rồi chuyển hướng tới:
   `http://localhost:3001/authorize?response_type=code&client_id=...&redirect_uri=http://localhost:3000/callback&state=...`
3. Tại `/callback?code=...&state=...`, so `state` với cookie. Sau đó máy chủ website gọi:
   ```bash
   curl -u "$CLIENT_ID:$CLIENT_SECRET" http://localhost:3001/api/oauth/token \
     -d grant_type=authorization_code -d code=$CODE -d redirect_uri=http://localhost:3000/callback
   ```
4. Kiểm tra `id_token` bằng khóa ở `/.well-known/jwks.json`. Với Node.js có thể dùng `verifyES256(token, jwk, { issuer, audience: client_id })` trong `src/jwt.js`. Đọc `sub` (địa chỉ ví) và `role` để tạo phiên và phân quyền trang.

`client_secret` chỉ được dùng ở máy chủ website, không bao giờ đưa xuống trình duyệt.

## Cấu trúc

```
src/
  index.js          khởi động
  app.js            router, phiên, kiểm tra Origin, phục vụ file tĩnh
  config.js         đọc .env
  db.js, schema.sql SQLite (node:sqlite)
  eth.js            keccak256, EIP-55, khôi phục địa chỉ từ chữ ký EIP-191, ABI
  siwe.js           phân tích và kiểm tra thông điệp EIP-4361
  jwt.js            JWT ES256 (token cho website) và HS256 (cookie phiên)
  registry.js       đọc BlockAuthRegistry qua JSON-RPC; chế độ offline
  http.js           lỗi, body, cookie, giới hạn tần suất, header bảo mật
  routes/auth.js    nonce, verify, logout
  routes/oauth.js   authorize, token, userinfo, JWKS
  routes/portal.js  hồ sơ, quản trị, quản lý ứng dụng
test/               unit, API, OAuth, chế độ on-chain (RPC giả lập)
```
