import {session} from '../lib/auth';
export default async function Shop({searchParams}){
 const user=await session(),q=await searchParams;
 return <><small>BLOCKAUTH · CỬA HÀNG MẪU</small><h1>Khu vực thành viên</h1>{q.error&&<p role="alert">Đăng nhập thất bại hoặc đã hết hạn. Vui lòng thử lại.</p>}{user?<section><h2>Chào mừng bạn trở lại</h2><p>{user.sub}</p><p>Vai trò tại cửa hàng · {user.role==='ADMIN'?'Quản trị viên':'Người dùng'}</p><a href="/admin">Quản trị cửa hàng</a><form method="post" action="/logout"><button>Đăng xuất</button></form></section>:<section><h2>Đăng nhập bằng ví</h2><p>Sử dụng danh tính BlockAuth để truy cập cửa hàng.</p><a href="/login">Đăng nhập bằng BlockAuth</a></section>}</>
}
