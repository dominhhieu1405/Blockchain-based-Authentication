# Blockchain-based-Authentication
BlockAuth – hệ thống xác thực đăng nhập bằng ví blockchain (bài tập lớn môn Công nghệ Blockchain).

Người dùng đăng nhập bằng chữ ký ví Ethereum (Sign-In with Ethereum, EIP-4361) thay cho mật khẩu. Danh tính, trạng thái khóa/mở và vai trò theo từng ứng dụng nằm trên smart contract. Website khác tích hợp "Đăng nhập bằng BlockAuth" qua OAuth 2.0, giống "Login with Google".

**Bản chạy thử (mạng Sepolia):**
- BlockAuth: https://blockchain-auth.luce.moe/
- Demo Shop: https://blockchain-demo.luce.moe/

## Thành viên và phân công

| Thư mục | Nội dung | Phụ trách |
| --- | --- | --- |
| `contracts/` | Smart contract BlockAuthRegistry (Solidity + Hardhat): danh tính, ứng dụng, vai trò; test, script deploy, test đầu-cuối ([hướng dẫn](contracts/README.md)) | Đỗ Minh Hiếu |
| `demo-shop/` | Website test (Demo Shop) tích hợp "Đăng nhập bằng BlockAuth" ([hướng dẫn](demo-shop/README.md)) | Đỗ Minh Hiếu |
| `dist/` | BlockAuth Portal (giao diện) | Cao Thế Mạnh |
| `portal/` | Mã nguồn và lệnh build của `dist/ethereum.js` (keccak256, checksum, mã hóa ABI) | Cao Thế Mạnh |
| `server/` | BlockAuth Server: SIWE, OAuth 2.0, API quản trị ([hướng dẫn chạy](server/README.md)) | Ngô Xuân Hậu |
| `docs/` | Thiết kế API/CSDL, chương kiến trúc – luồng đăng nhập – bảo mật (Ngô Xuân Hậu); chương smart contract (Đỗ Minh Hiếu) | Ngô Xuân Hậu, Đỗ Minh Hiếu |

## Kiến trúc

```
Người dùng + MetaMask ──ký SIWE──> BlockAuth Portal (dist/) ──/api──> BlockAuth Server (server/, :3001)
                       └─giao dịch (đăng ký, quản trị)──┐                    │ eth_call
                                                       ▼                    ▼
                                            BlockAuthRegistry (contracts/, Sepolia hoặc Hardhat)
Demo Shop (demo-shop/, :3000) ──/authorize, /api/oauth/token, JWKS──> BlockAuth Server
```

Chi tiết: [`docs/bao-cao-kien-truc-luong-dang-nhap-bao-mat.md`](docs/bao-cao-kien-truc-luong-dang-nhap-bao-mat.md), [`docs/hop-dong-thong-minh.md`](docs/hop-dong-thong-minh.md), [`docs/thiet-ke-api-va-csdl.md`](docs/thiet-ke-api-va-csdl.md).

## Chạy thử nhanh (chế độ offline, chưa cần blockchain)

Cần Node.js 22.13 trở lên (khuyên dùng 24+).

```bash
cd server && npm install && cp .env.example .env    # Windows: Copy-Item .env.example .env
# Điền địa chỉ ví MetaMask của bạn vào ADMIN_ADDRESSES trong server/.env
npm start                                           # http://localhost:3001
```

## Chạy đầy đủ trên blockchain local (Hardhat)

Mỗi lệnh dưới đây chạy trong một cửa sổ terminal riêng.

1. Chain local và hợp đồng:
   ```bash
   cd contracts && npm install
   npx hardhat node                                  # cửa sổ 1: chain 31337 tại http://127.0.0.1:8545, in 20 tài khoản có sẵn ETH
   WRITE_SERVER_ENV=1 npm run deploy:local           # cửa sổ 2: deploy, ghi REGISTRY_ADDRESS/RPC_URL/CHAIN_ID vào server/.env
   ```
   Trên Windows PowerShell: `$env:WRITE_SERVER_ENV=1; npm run deploy:local`.
2. Trong MetaMask: thêm mạng `http://127.0.0.1:8545`, chain ID `31337`. Import private key của tài khoản #0 mà `npx hardhat node` in ra: ví này là admin của hợp đồng.
3. BlockAuth Server: `cd server && npm install && npm start`, mở http://localhost:3001.
   1. Vào "Kết nối ví", bấm "Đăng ký danh tính" một lần, rồi ký thông điệp.
   2. Vào trang **Quản trị**, tạo ứng dụng "Demo Shop" với redirect `http://localhost:3000/callback`.
   3. Lưu `client_secret`, rồi bấm **Đăng ký on-chain**.
4. Demo Shop: `cd demo-shop && cp .env.example .env`, điền `CLIENT_ID` và `CLIENT_SECRET`, chạy `npm start`, mở http://localhost:3000 và bấm "Đăng nhập bằng BlockAuth".
5. Phân quyền: ở trang Quản trị của Portal, gán vai trò **Quản trị viên** cho một ví trong Demo Shop. Ví đó đăng nhập lại sẽ vào được trang `/admin` của cửa hàng.

Khi deploy lên Sepolia, làm theo [`contracts/README.md`](contracts/README.md).

## Kiểm thử

| Lệnh | Nội dung | Số test |
| --- | --- | --- |
| `cd contracts && npm test` | Hợp đồng BlockAuthRegistry (Hardhat + chai) | 17 |
| `cd contracts && npm run e2e` | Đầu-cuối trên chain thật: deploy → BlockAuth Server (on-chain) → Demo Shop, ví ký bằng ethers | 12 bước |
| `cd server && npm test` | Mật mã, SIWE, API, OAuth, chế độ on-chain (RPC giả lập) | 35 |
| `cd demo-shop && npm test` | Luồng đăng nhập của website tích hợp, kiểm tra ID token, CSRF | 11 |
| `cd portal && npm test` | Bản build `dist/ethereum.js` (checksum, selector, mã hóa ABI) | 3 |

`demo-shop` và `contracts` (e2e) dùng lại mã nguồn của `server/`, nên cần chạy `npm install` trong `server/` trước.
