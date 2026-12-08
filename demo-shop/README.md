# Demo Shop – website test tích hợp BlockAuth

Người phụ trách: Đỗ Minh Hiếu.

Cửa hàng mẫu chạy ở `http://localhost:3000`. Website dùng "Đăng nhập bằng BlockAuth" theo chuẩn OAuth 2.0 Authorization Code và chỉ dùng thư viện có sẵn của Node.js (không cài thêm gói nào).

| Đường dẫn | Việc làm |
| --- | --- |
| `GET /login` | Tạo `state` ngẫu nhiên, lưu cookie HttpOnly, chuyển sang `BLOCKAUTH_URL/authorize` |
| `GET /callback` | So `state`, đổi `code` lấy token ở máy chủ (gửi kèm `client_secret`), kiểm tra `id_token` (ES256 qua JWKS, `iss`, `aud`, `exp`), tạo phiên |
| `GET /account` | Địa chỉ ví và vai trò trong cửa hàng |
| `GET /admin` | Chỉ ví có vai trò `ADMIN` trong ứng dụng này mới vào được (gán trên hợp đồng bằng `setAppRole`) |
| `POST /logout` | Xóa phiên; chỉ nhận yêu cầu từ chính cửa hàng |

## Chạy

1. Trong trang Quản trị của BlockAuth Portal, tạo ứng dụng với redirect `http://localhost:3000/callback`. Khi chạy on-chain, bấm thêm **Đăng ký on-chain**.
2. Cấu hình và chạy cửa hàng:
   ```bash
   cp .env.example .env     # điền CLIENT_ID, CLIENT_SECRET, SESSION_SECRET
   npm start
   ```
3. Kiểm thử: `npm test` (11 test). Test chạy thật BlockAuth Server nên cần `npm install` trong `../server` trước.

Mã chính:
- [`src/blockauth.js`](src/blockauth.js): phía client OAuth, có thể chép sang website khác.
- [`src/app.js`](src/app.js): các route.
- [`src/views.js`](src/views.js): giao diện.
