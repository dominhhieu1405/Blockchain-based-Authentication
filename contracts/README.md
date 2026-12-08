# BlockAuthRegistry (smart contract)

Người phụ trách: Đỗ Minh Hiếu. Mô tả thiết kế: [`docs/hop-dong-thong-minh.md`](../docs/hop-dong-thong-minh.md).

Hợp đồng [`contracts/BlockAuthRegistry.sol`](contracts/BlockAuthRegistry.sol) dùng Solidity 0.8.20 và OpenZeppelin AccessControl 5. Nó lưu:
- danh tính ví và trạng thái khóa/mở;
- các ứng dụng tích hợp;
- vai trò và quyền truy cập của từng ví trong từng ứng dụng.

BlockAuth Server chỉ gọi các hàm đọc của hợp đồng nên không tốn gas.

## Lệnh

```bash
npm install
npm test               # 17 test cho hợp đồng
npm run e2e            # test đầu-cuối trên Hardhat node thật (cần npm install trong ../server)
npx hardhat node       # chain local 31337 tại http://127.0.0.1:8545
npm run deploy:local   # deploy lên chain local; WRITE_SERVER_ENV=1 để ghi luôn vào ../server/.env
```

Mỗi lần deploy ghi địa chỉ hợp đồng vào `deployments/<mạng>.json`.

## Deploy lên Sepolia

1. `cp .env.example .env`, rồi điền vào `.env`:
   - `DEPLOYER_PRIVATE_KEY`: ví có Sepolia ETH, lấy từ faucet. **Không đưa file này lên GitHub.**
   - `SEPOLIA_RPC_URL`: tùy chọn.
2. `npm run deploy:sepolia`. Ví deploy nhận `DEFAULT_ADMIN_ROLE` và `ADMIN_ROLE`; muốn giao cho ví khác thì đặt `ADMIN_ADDRESS`.
3. Điền vào `server/.env` ba dòng mà script in ra (`CHAIN_ID=11155111`, `RPC_URL`, `REGISTRY_ADDRESS`), rồi khởi động lại server.
4. Tùy chọn, xác minh mã nguồn trên Etherscan (cần `ETHERSCAN_API_KEY`):
   `npx hardhat verify --network sepolia <địa chỉ> <ví admin>`

## Đăng ký ứng dụng từ dòng lệnh

Trang Quản trị của Portal đã có nút **Đăng ký on-chain**. Nếu muốn dùng dòng lệnh:

```bash
CLIENT_ID=ba_xxx npx hardhat run scripts/register-app.js --network localhost
```
