# Deploy BlockAuth lên VPS sau Cloudflare

Mô hình triển khai:

```
Người dùng ──HTTPS──> Cloudflare (đám mây vàng) ──HTTPS──> VPS: Caddy :443 ──> BlockAuth Server 127.0.0.1:3001
                                                                         └──> Demo Shop       127.0.0.1:3000
BlockAuth Server ──eth_call──> RPC Sepolia ──> BlockAuthRegistry
```

- Firewall của VPS chỉ mở cổng 80/443 cho các dải IP của Cloudflare, cộng thêm SSH.
- Hai tiến trình Node chỉ nghe trên `127.0.0.1`.
- Server lấy IP thật của người dùng từ header `CF-Connecting-IP` (`TRUST_PROXY=cloudflare`).

## 1. Cloudflare

- **DNS:** tạo 2 bản ghi `A` tên `auth` và `shop`, trỏ về IP của VPS, bật **Proxied** (đám mây vàng).
- **SSL/TLS → Overview:** chọn **Full**. Kết nối từ Cloudflare vào VPS dùng chứng chỉ tự ký của Caddy (`tls internal`).
  - Muốn dùng **Full (strict)** thì tạo Origin Certificate trong Cloudflare, rồi thay `tls internal` bằng `tls /đường/dẫn/cert.pem /đường/dẫn/key.pem`.

## 2. Hợp đồng trên Sepolia (chạy trên máy dev)

1. Ví deploy và private key nằm trong `contracts/.env` (`DEPLOYER_PRIVATE_KEY`).
2. Nạp khoảng 0.05 Sepolia ETH vào ví deploy từ faucet.
3. Chạy:
   ```bash
   cd contracts
   EXTRA_ADMINS=<địa chỉ MetaMask của bạn> npm run deploy:sepolia    # ghi deployments/sepolia.json
   ```

`EXTRA_ADMINS` cấp `ADMIN_ROLE` cho ví MetaMask hằng ngày của bạn. Nhờ vậy bạn dùng trang Quản trị mà không phải import ví deploy vào MetaMask.

## 3. VPS (Ubuntu 22.04/24.04, chạy bằng root, đăng nhập SSH bằng key)

```bash
# Từ máy dev: chép code (không chép .env, node_modules, contracts) lên VPS
tar -c $(git ls-files server demo-shop dist deploy) | ssh root@<IP> "mkdir -p /opt/blockauth && tar -x -C /opt/blockauth"

# Trên VPS
bash /opt/blockauth/deploy/setup-vps.sh <tên-miền>                       # Node 24, Caddy, user blockauth, firewall
bash /opt/blockauth/deploy/configure.sh <tên-miền> <REGISTRY_ADDRESS>    # .env (tự tạo SESSION_SECRET), npm ci, service
```

## 4. Ứng dụng Demo Shop

```bash
# Trên VPS: tạo ứng dụng; client_secret ghi thẳng vào demo-shop/.env, không hiện ra
cd /opt/blockauth/server
sudo -u blockauth NODE_ENV=production npm run create-app -- --name "Demo Shop" \
  --redirect https://shop.<tên-miền>/callback --write-env ../demo-shop/.env
systemctl enable --now blockauth-shop
```

```bash
# Trên máy dev: đăng ký ứng dụng lên hợp đồng bằng ví deploy
cd contracts && CLIENT_ID=<client_id vừa in> npx hardhat run scripts/register-app.js --network sepolia
```

## 5. Kiểm tra

- `https://auth.<tên-miền>/config.js` phải có `"registryMode":"chain"` và đúng địa chỉ hợp đồng.
- Mở `https://shop.<tên-miền>`, bấm "Đăng nhập bằng BlockAuth", kết nối MetaMask (mạng Sepolia), đăng ký danh tính lần đầu, rồi ký.
- Xem log:
  ```bash
  journalctl -u blockauth-server -u blockauth-shop -f
  ```

## Cập nhật phiên bản mới

Chép lại code như bước 3, rồi trên VPS:

```bash
chown -R blockauth:blockauth /opt/blockauth
cd /opt/blockauth/server && sudo -u blockauth npm ci --omit=dev
systemctl restart blockauth-server blockauth-shop
```

Dữ liệu ở `/opt/blockauth/server/data` (CSDL SQLite và khóa ký token) được giữ nguyên qua các lần cập nhật; hãy sao lưu thư mục này.
