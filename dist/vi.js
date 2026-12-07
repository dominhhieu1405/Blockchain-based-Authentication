const messages = {
  NOT_SIGNED_IN: 'Hãy đăng nhập bằng ví để tiếp tục.',
  NOT_ADMIN: 'Ví này chưa có quyền quản trị hệ thống.',
  IDENTITY_NOT_REGISTERED: 'Ví chưa đăng ký danh tính. Hãy xác nhận giao dịch đăng ký một lần.',
  IDENTITY_DISABLED: 'Danh tính của ví đã bị khóa.',
  APP_DISABLED: 'Ứng dụng đã bị khóa.',
  APP_ACCESS_DENIED: 'Ví không được phép đăng nhập ứng dụng này.',
  INVALID_NONCE: 'Mã xác thực đã dùng hoặc hết hạn. Hãy ký lại.',
  INVALID_SIGNATURE: 'Chữ ký không khớp với ví đã chọn.',
  INVALID_CLIENT: 'Ứng dụng chưa được đăng ký.',
  INVALID_REDIRECT_URI: 'Địa chỉ nhận kết quả không khớp với đăng ký của ứng dụng.',
  INVALID_STATE: 'Yêu cầu đăng nhập đã mất thông tin phiên. Hãy mở lại từ cửa hàng.',
  DOMAIN_MISMATCH: 'Tên miền trong thông điệp không khớp với máy chủ.',
  WRONG_CHAIN: 'Ví đang dùng sai mạng. Hãy chuyển về mạng của dự án.',
  INVALID_MESSAGE: 'Thông điệp đăng nhập không hợp lệ.',
  MESSAGE_EXPIRED: 'Thông điệp đã hết hạn. Hãy ký lại.',
  MESSAGE_NOT_YET_VALID: 'Hãy kiểm tra ngày giờ của thiết bị rồi ký lại.',
  REGISTRY_UNAVAILABLE: 'Chưa đọc được hợp đồng. Hãy kiểm tra kết nối tới mạng blockchain.',
  RATE_LIMITED: 'Có quá nhiều yêu cầu. Vui lòng đợi rồi thử lại.',
  BAD_ORIGIN: 'Địa chỉ cổng xác thực không khớp cấu hình máy chủ.',
  4001: 'Bạn đã hủy yêu cầu trong ví.',
  4902: 'Ví chưa có mạng này. Hãy thêm mạng trong MetaMask rồi kết nối lại.',
  '-32002': 'Ví đang chờ xác nhận. Hãy mở cửa sổ MetaMask.'
};
export const apiMessage = code => messages[code] || 'Yêu cầu chưa thành công. Hãy kiểm tra kết nối và thử lại.';
export function display(value) {
  const labels = {USER:'Người dùng', ADMIN:'Quản trị viên', Active:'Đang hoạt động', ACTIVE:'Đang hoạt động',
    'Not registered':'Chưa đăng ký', Disabled:'Đã khóa', DISABLED:'Đã khóa', Unknown:'Chưa xác định',
    SUCCESS:'Thành công', 'BlockAuth Portal':'Cổng BlockAuth', 'Demo Shop':'Cửa hàng mẫu'};
  return labels[value] || messages[value] || value;
}
export const dateTime = value => new Date(value).toLocaleString('vi-VN');
