# Chương: Kiến trúc hệ thống, luồng đăng nhập và bảo mật

Người viết: Ngô Xuân Hậu (hạng mục 14). Chương này mô tả cách BlockAuth được ghép từ ba phần và cách một lần đăng nhập bằng ví diễn ra. Phần cuối nêu các mối đe dọa và biện pháp đã cài đặt, kèm kiểm thử chứng minh. Ba phần gồm:
- **Smart contract** và **website test Demo Shop** (Đỗ Minh Hiếu). Chi tiết hợp đồng ở chương [Smart contract BlockAuthRegistry](hop-dong-thong-minh.md).
- **Máy chủ xác thực** (Ngô Xuân Hậu).
- **Giao diện và website mẫu** (Cao Thế Mạnh).

## 1. Kiến trúc tổng thể

BlockAuth đóng vai trò giống "Google" trong "Login with Google". Website tích hợp không làm việc trực tiếp với ví hay blockchain: nó chuyển người dùng sang BlockAuth và nhận lại một ID token có chữ ký.

```mermaid
flowchart LR
  U[Người dùng<br/>Trình duyệt + MetaMask]
  subgraph BA[BlockAuth · cùng một origin]
    P[BlockAuth Portal<br/>dist/ · HTML/JS]
    S[BlockAuth Server<br/>server/ · Node.js]
    D[(SQLite<br/>nonce, mã, phiên, nhật ký)]
  end
  C[BlockAuthRegistry<br/>Smart contract · Sepolia]
  W[Website tích hợp<br/>Demo Shop]
  U -- ký thông điệp SIWE --> P
  P -- /api/auth/* --> S
  S --- D
  S -- eth_call: getIdentity, canLogin,<br/>getAppRole, hasRole --> C
  U -- đăng ký danh tính, thao tác quản trị<br/>(giao dịch từ ví) --> C
  W -- chuyển hướng /authorize --> P
  W -- POST /api/oauth/token --> S
```

| Thành phần | Nhiệm vụ | Công nghệ |
| --- | --- | --- |
| BlockAuth Portal | Kết nối ví, tạo và ký thông điệp SIWE, trang hồ sơ, trang quản trị | HTML/JS tĩnh, MetaMask (`window.ethereum`) |
| BlockAuth Server | Cấp nonce, xác minh chữ ký, đọc smart contract, quản lý phiên, cấp mã ủy quyền và token, quản lý ứng dụng tích hợp, ghi nhật ký | Node.js ≥ 22.13 (`node:http`, `node:sqlite`, `node:crypto`), thư viện `@noble/curves`, `@noble/hashes` |
| BlockAuthRegistry | Nguồn sự thật về danh tính, trạng thái khóa/mở, ứng dụng, vai trò theo ứng dụng | Solidity 0.8.20, OpenZeppelin AccessControl |
| Website tích hợp | Nút "Đăng nhập bằng BlockAuth", đổi mã lấy token ở máy chủ, phân quyền theo `role` | Bất kỳ ngôn ngữ nào hỗ trợ OAuth 2.0; bản mẫu `demo-shop/` dùng Node.js thuần |

**Điều chỉnh so với kế hoạch ban đầu.** Kế hoạch dự kiến backend dùng Next.js API routes và Prisma. Khi bắt tay làm, giao diện của nhóm là trang HTML/JS tĩnh, không dùng Next.js. Vì vậy máy chủ được viết bằng Node.js thuần và dùng SQLite có sẵn của Node (`node:sqlite`), với ba lý do:
- Chỉ phụ thuộc hai thư viện mật mã nhỏ, đã được kiểm toán.
- Không cần tải engine của Prisma.
- Cài và chạy trên Windows chỉ bằng `npm install` và `npm start`.

Chức năng và lược đồ dữ liệu giữ đúng như thiết kế.

**Dữ liệu on-chain và off-chain.**
- **On-chain:** danh tính, trạng thái, ứng dụng và vai trò. Mọi thay đổi đều minh bạch và kiểm tra được trên Etherscan.
- **Off-chain:** những dữ liệu cần thay đổi nhanh hoặc phải giữ bí mật, gồm nonce, mã ủy quyền, phiên, hash của `client_secret` và nhật ký đăng nhập. Để trên chuỗi thì tốn gas và công khai, nên giữ ở SQLite.

## 2. Luồng đăng nhập

### 2.1. Đăng nhập vào website tích hợp

```mermaid
sequenceDiagram
  autonumber
  actor U as Người dùng
  participant W as Demo Shop
  participant P as BlockAuth Portal
  participant S as BlockAuth Server
  participant C as BlockAuthRegistry
  U->>W: Bấm "Đăng nhập bằng BlockAuth"
  W->>W: Tạo state ngẫu nhiên, lưu cookie
  W-->>U: 302 tới /authorize?client_id&redirect_uri&state
  U->>S: GET /authorize
  S->>S: Kiểm tra client đang hoạt động, redirect_uri khớp chính xác, có state
  S-->>P: Trả trang ký ví
  P->>U: Kết nối MetaMask
  P->>S: GET /api/auth/nonce
  S-->>P: nonce (hết hạn 5 phút)
  P->>U: personal_sign(thông điệp SIWE)
  U-->>P: chữ ký (private key không rời ví)
  P->>S: POST /api/auth/verify {message, signature, client_id, redirect_uri, state}
  S->>S: Kiểm tra tên miền, URI, chain ID, thời hạn; dùng nonce; khôi phục địa chỉ
  S->>C: getIdentity, canLogin, getAppRole (eth_call, không tốn gas)
  C-->>S: đã đăng ký, đang hoạt động, role
  S->>S: Tạo mã ủy quyền (60 giây, 1 lần), ghi nhật ký
  S-->>P: redirect_url = redirect_uri?code&state
  P-->>U: Chuyển hướng về Demo Shop
  U->>W: GET /callback?code&state
  W->>W: So state với cookie
  W->>S: POST /api/oauth/token (code + client_secret)
  S->>C: canLogin (kiểm tra lại)
  S-->>W: id_token, access_token (JWT ES256)
  W->>S: GET /.well-known/jwks.json
  W->>W: Kiểm tra chữ ký, iss, aud, exp của id_token; tạo phiên theo role
```

Thông điệp người dùng nhìn thấy trong MetaMask (do Portal tạo):

```
localhost:3001 wants you to sign in with your Ethereum account:
0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266

Dang nhap vao BlockAuth.

URI: http://localhost:3001/authorize
Version: 1
Chain ID: 11155111
Nonce: XC7UlFoaIrqYGvpmtEad6E50
Issued At: 2026-12-07T09:00:00.000Z
Expiration Time: 2026-12-07T09:05:00.000Z
```

Máy chủ xác minh chữ ký theo EIP-191:
1. Tính `keccak256("\x19Ethereum Signed Message:\n" + độ dài + thông điệp)`.
2. Khôi phục khóa công khai secp256k1 từ `(r, s, v)`.
3. Địa chỉ là 20 byte cuối của `keccak256(khóa công khai)`.
4. Địa chỉ này phải trùng địa chỉ ghi trong thông điệp.

### 2.2. Lần đầu dùng và đăng nhập vào chính Portal

- **Ví chưa đăng ký:** bước 15 trả lỗi `IDENTITY_NOT_REGISTERED`. Portal hiện nút "Đăng ký danh tính" để người dùng gửi giao dịch `registerIdentity()` một lần, rồi ký lại. Từ lần sau chỉ ký thông điệp, không tốn gas.
- **Đăng nhập thẳng vào Portal** (không có `client_id`): luồng dừng sau bước 15. Máy chủ chỉ tạo cookie phiên `ba_session` để dùng trang hồ sơ và trang quản trị.

### 2.3. Token trả cho website

| Trường | Giá trị |
| --- | --- |
| `iss` | Origin của BlockAuth, ví dụ `http://localhost:3001` |
| `sub`, `wallet_address` | Địa chỉ ví dạng checksum |
| `aud` | `client_id` của website |
| `role` | Vai trò đọc từ `getAppRole` trên hợp đồng |
| `chain_id` | 11155111 |
| `iat`, `exp`, `auth_time` | Thời điểm cấp, hết hạn (1 giờ), thời điểm ký |

Token được ký bằng ES256 (ECDSA P-256). Website chỉ cần khóa công khai ở `/.well-known/jwks.json`, không cần biết bí mật nào của BlockAuth.

## 3. Bảo mật

| Mối đe dọa | Biện pháp đã cài đặt | Vị trí trong mã | Kiểm thử |
| --- | --- | --- | --- |
| Dùng lại chữ ký cũ (replay) | Nonce 24 ký tự ngẫu nhiên, hết hạn 5 phút, đánh dấu đã dùng bằng một câu UPDATE atomic trước khi kiểm chữ ký; thông điệp có `Expiration Time` | `routes/auth.js`, `db.js` (`consumeNonce`) | *nonce is alphanumeric and single-use*; *rejects … expired messages* |
| Website giả xin chữ ký (phishing) | Tên miền và origin của URI trong thông điệp phải trùng `PUBLIC_ORIGIN`; MetaMask cũng cảnh báo khi tên miền không khớp trang đang mở | `siwe.js` (`validateSiweFields`) | *rejects wrong domain…* |
| Chữ ký tạo trên mạng khác | Chỉ nhận `Chain ID` = `CHAIN_ID` | `siwe.js` | *…wrong chain…* |
| Giả chữ ký, chữ ký dị dạng | Khôi phục địa chỉ bằng thư viện đã kiểm toán `@noble/curves`; từ chối chữ ký high-s (EIP-2) và `v` sai | `eth.js` | *recovers the Hardhat account #0 address…*; *rejects a signature from another wallet* |
| Đánh cắp mã ủy quyền | Mã 256 bit, chỉ lưu SHA-256, hết hạn 60 giây, dùng 1 lần, gắn với `client_id` + `redirect_uri`; đổi token phải có `client_secret` | `routes/oauth.js` | *token endpoint rejects wrong secret, wrong redirect_uri and expired codes*; *full flow… (mã chỉ dùng một lần)* |
| Chuyển hướng tới địa chỉ lạ (open redirect) | `redirect_uri` so khớp chính xác danh sách đã đăng ký, chỉ https (http chỉ cho localhost), không có `#fragment`; kiểm tra trước khi hiện trang ký | `routes/oauth.js`, `routes/portal.js` | */authorize validates client, redirect_uri and state…*; *redirect_uri rules* |
| CSRF ở bước callback | Bắt buộc `state` (8–512 ký tự) và trả nguyên về website để so với cookie | `routes/oauth.js` | */authorize validates…* |
| CSRF vào API của Portal | API thay đổi trạng thái dùng cookie chỉ nhận header `Origin` đúng của BlockAuth; cookie `SameSite=Lax` | `app.js` | *requires the portal Origin (CSRF protection)* |
| Lộ phiên | Cookie `HttpOnly` (+ `Secure` khi chạy https), hết hạn 1 giờ, lưu ở CSDL nên đăng xuất là thu hồi ngay | `routes/auth.js`, `db.js` | *logout revokes the session* |
| Lộ `client_secret` | Chỉ hiện một lần khi tạo; CSDL chỉ lưu SHA-256; so sánh bằng `timingSafeEqual`; có API cấp secret mới | `routes/portal.js`, `routes/oauth.js` | *admin creates… secret is never listed*; *rotating the secret…* |
| Ví bị mất hoặc bị lộ | Admin khóa danh tính trên hợp đồng; máy chủ đọc `getIdentity` mỗi lần đăng nhập và đọc lại `canLogin` khi đổi mã lấy token | `routes/auth.js`, `routes/oauth.js` | *disabled and unregistered identities cannot sign in*; *ID token carries the on-chain app role… (khóa ví sau khi nhận mã)* |
| Lạm dụng quyền quản trị | API quản trị yêu cầu ví có `ADMIN_ROLE` (hoặc `DEFAULT_ADMIN_ROLE`) trên hợp đồng | `routes/portal.js`, `registry.js` | *only ADMIN wallets reach admin APIs*; *on-chain admin (hasRole ADMIN_ROLE)…* |
| Không đọc được blockchain | Từ chối với lỗi 503 thay vì cho qua (fail closed) | `registry.js`, `app.js` | *RPC outage returns 503…* |
| Spam nonce, dò mã, dò secret | Giới hạn theo IP: nonce 30, verify 20, token 60 yêu cầu/phút; trả 429 kèm `Retry-After` | `http.js` (`RateLimiter`) | *nonce endpoint returns 429 after the limit* |
| Clickjacking, XSS, lộ mã qua Referer | Header `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, `script-src 'self'`, `Referrer-Policy: no-referrer`, `nosniff` | `http.js` | *serves the portal with security headers* |
| Đọc file ngoài thư mục giao diện | Chuẩn hóa đường dẫn, chỉ phục vụ file nằm trong `dist/` | `app.js` | *blocks path traversal* |
| Lộ khóa bí mật của hệ thống | `SESSION_SECRET` trong `.env` (không đưa lên GitHub); khóa ký token lưu file quyền 600 | `config.js`, `jwt.js`, `.gitignore` | — |

Ngoài các biện pháp trên:
- Private key không bao giờ rời ví: máy chủ không có API nào nhận private key.
- Đăng nhập không tốn gas vì chỉ ký thông điệp. Giao dịch chỉ phát sinh khi đăng ký danh tính lần đầu và khi admin thay đổi quyền.

## 4. Kiểm thử máy chủ

Chạy `npm test` trong thư mục `server`. Kết quả: **35/35 kiểm thử đạt**, gồm:

| Nhóm | Số test | Nội dung |
| --- | --- | --- |
| Đơn vị (mật mã, SIWE, JWT, quy tắc) | 10 | Vector chuẩn EIP-55; `hashMessage("hello world")`; khôi phục đúng địa chỉ tài khoản Hardhat #0; selector `hasRole`; phân tích và từ chối thông điệp SIWE sai; JWT ES256/HS256; quy tắc `redirect_uri`; rate limiter |
| API Portal | 12 | File tĩnh và header bảo mật, `/config.js` sinh từ cấu hình, path traversal, nonce dùng 1 lần, phiên, chữ ký sai ví, sai tên miền/chain/hết hạn, CSRF, đăng xuất, ví bị khóa/chưa đăng ký, quyền admin, quản lý ứng dụng |
| OAuth | 4 | `/authorize`; luồng đầy đủ tới ID token kiểm tra được bằng JWKS; mã dùng lại, sai secret, sai `redirect_uri`, mã hết hạn; đổi secret, khóa ứng dụng |
| Độ bền | 2 | Chuỗi mã hóa `%` sai trong đường dẫn, header Basic, cookie của trang khác trả 400/401 chứ không làm sập (500); trang quản trị báo chế độ registry và trạng thái ứng dụng |
| Giới hạn tần suất | 1 | Yêu cầu thứ 31 bị trả 429 |
| Chế độ on-chain | 6 | Dùng một JSON-RPC giả lập BlockAuthRegistry: admin theo `hasRole`, `getIdentity`, vai trò trong ID token, `getApp` và `/config.js`, calldata đúng ABI, RPC lỗi trả 503 |

Các phần khác có bộ kiểm thử riêng:
- **Hợp đồng:** 17 test, và test đầu-cuối 12 bước trên Hardhat node thật (xem chương smart contract).
- **Demo Shop:** 11 test chạy thật BlockAuth Server. Chúng kiểm tra luồng `/login` → `/authorize` → ký → `/callback`, chống CSRF bằng `state`, mã không dùng lại được, ID token sai `aud`/`iss`/chữ ký/hết hạn hoặc `alg: none` đều bị từ chối, cookie phiên giả bị bỏ qua, và đăng xuất chéo trang bị chặn.

## 5. Hạn chế

- Chỉ hỗ trợ ví thường (EOA) qua MetaMask. Ví hợp đồng (EIP-1271), WalletConnect và nhiều chain nằm ngoài phạm vi.
- Mất private key thì mất danh tính. Admin chỉ có thể khóa ví cũ, chưa có cơ chế chuyển danh tính sang ví mới.
- Giới hạn tần suất lưu trong RAM của một tiến trình. Nếu chạy nhiều máy chủ cần chuyển sang Redis.
- Kết quả đọc hợp đồng được lưu tạm 5 giây (`REGISTRY_CACHE_MS`) để giảm số lần gọi RPC. Vì vậy một lệnh khóa ví có hiệu lực chậm tối đa 5 giây; đặt 0 nếu cần chặn tức thì.
