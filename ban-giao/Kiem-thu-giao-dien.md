# Kịch bản và biên bản kiểm thử giao diện BlockAuth
**Người phụ trách:** Cao Thế Mạnh. **Môi trường:** Chromium, Hardhat local 31337, Portal/API cổng 3001, cửa hàng Next.js cổng 3000. Khóa ký của hai tài khoản thử được nút Hardhat quản lý. Trình duyệt tự động gọi giao diện ví EIP-1193; bước nhấn xác nhận trong cửa sổ MetaMask dành cho lượt trình bày thủ công.

| Mục | Thao tác | Kết quả đã quan sát |
| --- | --- | --- |
| 15 | Mở trang chủ ở chiều rộng 390, 768 và 1440 px | Giao diện tiếng Việt vừa chiều ngang cả ba kích thước. |
| 15 | Chọn kết nối trong trình duyệt thiếu ví | Xuất hiện hướng dẫn bật MetaMask bằng tiếng Việt. |
| 16 | Dùng ví số 1 trên mạng mới, ký thông điệp từ cửa hàng | Máy chủ yêu cầu đăng ký lần đầu. |
| 16 | Xác nhận registerIdentity, chờ biên nhận và ký lại | Giao dịch được ghi lên Hardhat và máy chủ xác minh chữ ký mới. |
| 17 | Đi từ cửa hàng đến /authorize rồi về /callback | Cửa hàng đổi mã, xác minh token ES256 và tạo phiên đúng vai trò. |
| 17 | Mở /admin ở cửa hàng bằng hai phiên riêng | Ví USER bị từ chối; ví ADMIN xem được bộ sưu tập hội viên. |
| 18 | Mở trang quản trị hệ thống bằng hai ví | Ví số 1 nhận thông báo thiếu quyền; ví số 0 xem đủ ba bảng. |
| 19 | Mở hồ sơ sau lần đăng nhập | Địa chỉ hiển thị khớp ví ký, có vai trò theo ứng dụng và thời gian đăng nhập. |
| 20 | Đăng xuất ở cả cửa hàng và Portal | Cửa hàng quay về nút đăng nhập; hồ sơ yêu cầu xác thực lại. |
| 20 | Khóa danh tính thử, thử đăng nhập mới rồi mở lại | API từ chối ví bị khóa; trạng thái được mở lại sau phép thử. |

**Kết quả bổ sung:** 31/31 kiểm thử backend đạt. Bộ kiểm thử API bao phủ thời hạn của mã xác thực, chữ ký, token, trạng thái ứng dụng và quyền. Có thể lặp lại bằng các lệnh trong README.

**Thao tác kiểm tra thủ công trên máy thuyết trình:** chọn nhầm mạng rồi chuyển lại Hardhat trong MetaMask; hủy một yêu cầu ký và thử lại; theo dõi biên nhận đăng ký trong mục hoạt động của MetaMask. Các lượt tự động không xác nhận ngôn ngữ hoặc bố cục của chính tiện ích trên máy cá nhân.

### Trích kết quả từ lượt chạy tích hợp

- ĐẠT — API yêu cầu đăng ký cho ví mới
- ĐẠT — Giao dịch đăng ký được xác nhận tại khối 6 · 0x4b6148b139fa5e43ecd17b764e890eb6f91eebfb20528f0ec396a3aad3baddea
- ĐẠT — Đăng nhập SIWE và chuyển hướng đúng state cho USER
- ĐẠT — Hồ sơ, vai trò theo ứng dụng, lịch sử đăng nhập lấy từ backend
- ĐẠT — Ví thường bị từ chối; ví quản trị đọc được danh sách ví, ứng dụng, nhật ký
- ĐẠT — Mã ủy quyền được đổi thành ID token ES256; khóa JWKS xác minh được chữ ký
- ĐẠT — Vai trò ADMIN trong phiên cửa hàng khớp với dữ liệu trên chuỗi
- ĐẠT — Khóa danh tính thử nghiệm trên chuỗi chặn đăng nhập mới; đã mở lại ví thử
- ĐẠT — Đăng xuất làm hết hiệu lực phiên Portal
- ĐẠT — Ứng dụng Next.js nhận callback, tạo phiên và hiển thị trang quản trị đúng với USER
- ĐẠT — Ứng dụng Next.js nhận callback, tạo phiên và hiển thị trang quản trị đúng với ADMIN

Mã giao dịch ở trên thuộc mạng Hardhat cục bộ của lượt chạy này. Khi khởi tạo mạng mới, mã giao dịch có thể thay đổi.
