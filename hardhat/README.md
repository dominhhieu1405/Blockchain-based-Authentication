# Mạng Hardhat phục vụ thực hành BlockAuth

Bộ khung Hardhat 3, ethers, Mocha và các ví dụ Counter, Token được giữ từ gói thực hành. BlockAuth dùng hợp đồng BlockAuthRegistryLocal.sol và tập lệnh setup-blockauth.mjs cho phần kiểm thử của giao diện.

Ở thư mục gốc dự án, chạy npm ci --prefix hardhat để cài đặt. Dùng npm --prefix hardhat run chain để mở nút cục bộ. Trong terminal khác, chạy npm --prefix hardhat run setup:local sau khi đã cài cả thư viện máy chủ. Hướng dẫn đầy đủ nằm trong README.md ở thư mục gốc.

Tài khoản thử số 0 có quyền quản trị. Tài khoản số 1 dùng để minh họa việc đăng ký danh tính lần đầu. Registry cục bộ phục vụ bài trình diễn trên mạng 31337.
