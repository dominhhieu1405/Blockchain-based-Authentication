// Giao diện HTML của Demo Shop (render phía máy chủ, không cần JavaScript trên trình duyệt).
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
const ROLE_LABEL = { USER: 'Người dùng', ADMIN: 'Quản trị viên', MODERATOR: 'Điều phối viên', EDITOR: 'Biên tập viên' };
const roleLabel = (r) => ROLE_LABEL[r] || r;

const PRODUCTS = [
  { name: 'Thẻ thành viên Bạc', price: '0,005 ETH', note: 'Mở khóa ưu đãi hằng tháng', members: false },
  { name: 'Sổ tay Web3', price: '149.000 ₫', note: 'Ghi chép cho người mới bắt đầu', members: false },
  { name: 'Áo thun BlockAuth', price: '259.000 ₫', note: 'Cotton 100%, in logo phản quang', members: false },
  { name: 'Ấn bản hội viên', price: '0,02 ETH', note: 'Chỉ dành cho ví đã đăng nhập', members: true },
];

function layout({ title, user }, body) {
  const nav = user
    ? `<a href="/account">Tài khoản</a>${user.role === 'ADMIN' ? '<a href="/admin">Quản trị</a>' : ''}
       <span class="chip" title="${esc(user.sub)}">${esc(short(user.sub))} · ${esc(roleLabel(user.role))}</span>
       <form method="post" action="/logout"><button type="submit" class="link">Đăng xuất</button></form>`
    : '<a class="btn" href="/login">Đăng nhập bằng BlockAuth</a>';
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Demo Shop</title>
<link rel="stylesheet" href="/shop.css">
</head>
<body>
<header class="top"><a class="logo" href="/">Demo<span>Shop</span></a><nav>${nav}</nav></header>
<main>${body}</main>
<footer>Website mẫu tích hợp đăng nhập bằng ví qua BlockAuth (OAuth 2.0 + Sign-In with Ethereum).</footer>
</body>
</html>`;
}

export function home(ctx) {
  const { user, configured } = ctx;
  const items = PRODUCTS.map((p) => {
    const locked = p.members && !user;
    return `<li class="card${locked ? ' locked' : ''}"><h3>${esc(p.name)}</h3><p>${esc(p.note)}</p>
      <div class="row"><strong>${esc(p.price)}</strong>${locked ? '<span class="muted">Đăng nhập để xem</span>' : '<button type="button" disabled>Thêm vào giỏ</button>'}</div></li>`;
  }).join('');
  const hero = user
    ? `<h1>Chào mừng trở lại!</h1><p>Bạn đã đăng nhập bằng ví <code>${esc(user.sub)}</code> với vai trò <strong>${esc(roleLabel(user.role))}</strong>.</p>`
    : `<h1>Mua sắm không cần mật khẩu</h1><p>Đăng nhập bằng ví Ethereum qua BlockAuth. Cửa hàng chỉ nhận địa chỉ ví và vai trò, không bao giờ thấy khóa bí mật của bạn.</p>
       ${configured ? '<a class="btn big" href="/login">Đăng nhập bằng BlockAuth</a>' : '<p class="warn">Cửa hàng chưa được cấu hình CLIENT_ID / CLIENT_SECRET. Xem demo-shop/README.md.</p>'}`;
  return layout({ title: 'Trang chủ', user }, `<section class="hero">${hero}</section><h2>Sản phẩm</h2><ul class="grid">${items}</ul>`);
}

export function account({ user }) {
  return layout({ title: 'Tài khoản', user }, `<section class="panel"><h1>Tài khoản của bạn</h1>
    <dl>
      <dt>Địa chỉ ví</dt><dd><code>${esc(user.sub)}</code></dd>
      <dt>Vai trò trong cửa hàng</dt><dd>${esc(roleLabel(user.role))}</dd>
      <dt>Chain ID</dt><dd>${esc(user.chain_id)}</dd>
      <dt>Ký thông điệp lúc</dt><dd>${user.auth_time ? esc(new Date(user.auth_time * 1000).toLocaleString('vi-VN')) : ''}</dd>
    </dl>
    <p class="muted">Vai trò được đọc từ hợp đồng BlockAuthRegistry (getAppRole) tại thời điểm đăng nhập và nằm trong ID token có chữ ký ES256.</p>
    ${user.role === 'ADMIN' ? '<a class="btn" href="/admin">Vào trang quản trị cửa hàng</a>' : ''}</section>`);
}

export function admin({ user }) {
  const orders = [['#1042', 'Ấn bản hội viên', 'Đã thanh toán'], ['#1041', 'Áo thun BlockAuth', 'Đang giao'], ['#1039', 'Sổ tay Web3', 'Hoàn tất']];
  return layout({ title: 'Quản trị cửa hàng', user }, `<section class="panel"><h1>Quản trị cửa hàng</h1>
    <p>Trang này chỉ mở cho ví có vai trò <strong>Quản trị viên</strong> trong ứng dụng Demo Shop.</p>
    <table><thead><tr><th>Đơn hàng</th><th>Sản phẩm</th><th>Trạng thái</th></tr></thead><tbody>
    ${orders.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`);
}

export function forbidden({ user }) {
  return layout({ title: 'Không có quyền', user }, `<section class="panel"><h1>Không có quyền truy cập</h1>
    <p>Ví của bạn có vai trò <strong>${esc(roleLabel(user.role))}</strong>. Trang quản trị cần vai trò Quản trị viên, do quản trị viên BlockAuth gán trên hợp đồng.</p>
    <a href="/">Về trang chủ</a></section>`);
}

export function setup(ctx) {
  return layout({ title: 'Chưa cấu hình', user: ctx.user }, `<section class="panel"><h1>Cửa hàng chưa được cấu hình</h1>
    <ol><li>Vào trang Quản trị của BlockAuth (<code>${esc(ctx.blockauthUrl)}/#admin</code>) và tạo ứng dụng với redirect_uri <code>…/callback</code> của cửa hàng.</li>
    <li>Điền <code>CLIENT_ID</code>, <code>CLIENT_SECRET</code> vào <code>demo-shop/.env</code> rồi khởi động lại.</li></ol></section>`);
}

export function loginError(ctx) {
  return layout({ title: 'Đăng nhập thất bại', user: ctx.user }, `<section class="panel"><h1>Đăng nhập chưa thành công</h1>
    <p>${esc(ctx.message)}</p><p class="muted"><code>${esc(ctx.code)}</code></p><a class="btn" href="/login">Thử lại</a> <a href="/">Về trang chủ</a></section>`);
}

export function notFound(ctx) {
  return layout({ title: 'Không tìm thấy', user: ctx.user }, '<section class="panel"><h1>Không tìm thấy trang</h1><a href="/">Về trang chủ</a></section>');
}
