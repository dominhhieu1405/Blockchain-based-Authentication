-- Cơ sở dữ liệu off-chain của BlockAuth Server (SQLite).
-- Dữ liệu danh tính, trạng thái và vai trò nằm trên smart contract BlockAuthRegistry;
-- ở đây chỉ lưu những gì cần cho phiên đăng nhập và tích hợp OAuth.

-- Nonce cấp cho mỗi lần ký SIWE: dùng một lần, hết hạn sau 5 phút.
CREATE TABLE IF NOT EXISTS nonces (
  nonce       TEXT PRIMARY KEY,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);

-- Website/ứng dụng tích hợp (OAuth client). client_secret chỉ lưu dạng SHA-256.
CREATE TABLE IF NOT EXISTS clients (
  client_id      TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  secret_hash    TEXT NOT NULL,
  redirect_uris  TEXT NOT NULL,            -- mảng JSON, so khớp chính xác
  status         TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DISABLED')),
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);

-- Mã ủy quyền (authorization code): chỉ lưu hash, dùng một lần, hết hạn sau 60 giây.
CREATE TABLE IF NOT EXISTS auth_codes (
  code_hash     TEXT PRIMARY KEY,
  client_id     TEXT NOT NULL REFERENCES clients(client_id),
  address       TEXT NOT NULL,
  redirect_uri  TEXT NOT NULL,
  role          TEXT NOT NULL,
  auth_time     INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER
);

-- Phiên đăng nhập của chính BlockAuth Portal (cookie HttpOnly chứa id phiên đã ký).
CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  address     TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  revoked_at  INTEGER
);

-- Ví đã từng đăng nhập (để trang quản trị liệt kê người dùng).
CREATE TABLE IF NOT EXISTS users (
  address         TEXT PRIMARY KEY,
  first_login_at  INTEGER NOT NULL,
  last_login_at   INTEGER NOT NULL
);

-- Nhật ký đăng nhập: cả thành công lẫn bị từ chối (result = SUCCESS hoặc mã lỗi).
CREATE TABLE IF NOT EXISTS login_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  address     TEXT NOT NULL,
  client_id   TEXT,
  result      TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_logs_address ON login_logs(address, created_at);
CREATE INDEX IF NOT EXISTS idx_login_logs_time ON login_logs(created_at);

-- Chỉ dùng ở chế độ offline (chưa có smart contract): giả lập trạng thái danh tính và vai trò.
CREATE TABLE IF NOT EXISTS dev_identities (
  address     TEXT PRIMARY KEY,
  registered  INTEGER NOT NULL DEFAULT 1,
  active      INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS dev_roles (
  client_id  TEXT NOT NULL,
  address    TEXT NOT NULL,
  role       TEXT NOT NULL,
  PRIMARY KEY (client_id, address)
);
