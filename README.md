# BlockAuth — đăng nhập bằng ví Ethereum

Bản bàn giao của Cao Thế Mạnh cho các mục 15–21. Cổng xác thực, cửa hàng, trang hồ sơ và trang quản trị sử dụng tiếng Việt. Hướng dẫn dưới đây chạy toàn bộ luồng trên máy Windows bằng bộ Hardhat 3 từ bài thực hành của nhóm.

## 1. Chuẩn bị

Cài Node.js 24 LTS, Git và tiện ích MetaMask trên Chrome. Giải nén ZIP. Tại thư mục có package.json, server, hardhat và demo-shop, mở PowerShell. Ba cửa sổ terminal bên dưới đều mở tại thư mục này.

Cài thư viện một lần:

    npm.cmd ci
    npm.cmd ci --prefix server
    npm.cmd ci --prefix hardhat

## 2. Khởi động

**Terminal 1 — Mạng blockchain cục bộ**

    npm.cmd --prefix hardhat run chain

Giữ terminal mở. Mạng cung cấp các tài khoản thử nghiệm có ETH local.

**Terminal 2 — Cấu hình hợp đồng, sau đó chạy Portal và API**

    npm.cmd --prefix hardhat run setup:local
    npm.cmd --prefix server start

Lệnh thiết lập biên dịch và triển khai BlockAuthRegistryLocal, đăng ký cửa hàng, cấp quyền cho ví thử số 0 và tạo các tệp cấu hình cục bộ. API trực tiếp phục vụ giao diện ở http://localhost:3001. Khi tạo lại mạng Hardhat, chạy lại setup:local trước khi khởi động hai ứng dụng.

**Terminal 3 — Cửa hàng tích hợp**

    npm.cmd run shop

Mở http://localhost:3000 để bắt đầu từ cửa hàng. Dùng đúng localhost cho hai website để khớp tên miền ký và địa chỉ nhận kết quả.

## 3. Thử bằng MetaMask

1. Thêm mạng Hardhat trong MetaMask với RPC http://127.0.0.1:8545, mã chuỗi 31337 và ký hiệu ETH.
2. Trong hồ sơ trình duyệt dùng cho bài thực hành, nhập tài khoản thử số 1 từ terminal Hardhat. Ví này có ETH thử để thanh toán giao dịch đăng ký. Chỉ dùng những tài khoản phát sẵn này trên mạng cục bộ.
3. Ở cửa hàng, bấm **Đăng nhập bằng BlockAuth**, **Kết nối MetaMask**, sau đó **Ký thông điệp**. Với ví mới, xác nhận **Đăng ký danh tính**, đợi biên nhận rồi ký lại. Cửa hàng sẽ hiển thị vai trò **Người dùng**.
4. Bấm **Quản trị cửa hàng** để thấy thông báo từ chối. Mở http://localhost:3001/#profile để xem địa chỉ ví, trạng thái, vai trò và lịch sử đăng nhập.
5. Đăng xuất ở cửa hàng và Portal. Chuyển sang tài khoản thử số 0 đã được cấp quyền rồi đăng nhập lại từ cửa hàng. Kiểm tra cả http://localhost:3000/admin và http://localhost:3001/#admin. Trang quản trị hệ thống hiển thị người dùng, ứng dụng và nhật ký.
6. Nút **Thử ngay** trên trang chủ mở một phần mô phỏng. Để chứng minh giao dịch blockchain khi bảo vệ, bắt đầu từ **Đăng nhập bằng BlockAuth** ở cổng 3000.

## 4. Kiểm tra lại kết quả

Chạy kiểm thử API độc lập:

    npm.cmd test --prefix server

Giữ ba terminal ở phần 2 đang chạy để kiểm tra hợp đồng, API và phiên cửa hàng:

    npm.cmd --prefix hardhat run test:local -- --shop

Kiểm thử giao diện dùng Chromium và trình cung cấp ví thử EIP-1193. Chữ ký SIWE và giao dịch đăng ký được gửi tới nút Hardhat đang chạy. Mở thêm một terminal:

    npx.cmd playwright install chromium
    node qa/gui.mjs

Lần chạy lại với ví số 1 đã đăng ký sẽ bỏ qua giao dịch đăng ký trùng. Muốn thấy lần đầu sử dụng, khởi động một mạng Hardhat mới rồi chạy lại bước cấu hình. Kết quả và các bước kiểm tra thủ công nằm trong ban-giao/Kiem-thu-giao-dien.md.

## 5. Thành phần bàn giao

| Thư mục | Nội dung |
| --- | --- |
| dist | Giao diện BlockAuth tiếng Việt và bộ kết nối ví |
| demo-shop | Cửa hàng Next.js, xử lý chuyển hướng, đổi mã và kiểm tra JWT ES256 bằng JWKS |
| server | API xác thực của nhóm, SQLite, cấp nonce, kiểm tra vai trò từ hợp đồng |
| hardhat | Bộ thực hành Hardhat 3 Mạnh gửi cùng hợp đồng và lệnh thiết lập kiểm thử local |
| scaffold-eth | Khung Scaffold-ETH 2 đã khởi tạo cho mục 15 |
| portal | Bản đóng gói giao diện tĩnh qua Next.js, dùng để build riêng |
| qa | Kịch bản trình duyệt kiểm tra trực tiếp hai vai trò và đăng xuất |
| ban-giao | PowerPoint có ghi chú thuyết trình, video MP4 có phụ đề, chương báo cáo Word, kịch bản và kết quả kiểm thử |

Đăng ký và phân quyền được kiểm tra trên Hardhat 31337. Bộ thực hành đính kèm ban đầu có Counter và Token; Registry local bổ sung phục vụ kiểm thử tích hợp. Khi chuyển sang Sepolia, nhóm cần địa chỉ Registry chính thức, RPC, mã chuỗi 11155111 và cấu hình ứng dụng tương ứng. Tên hàm hợp đồng, nhãn chuẩn EIP-4361, tên thư viện và tên biến môi trường giữ nguyên để tương thích giao thức.
