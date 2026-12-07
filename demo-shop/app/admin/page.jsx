import {session} from '../../lib/auth';
export default async function Admin(){
 const user=await session();
 if(user?.role!=='ADMIN')return <section><h1>Truy cập bị từ chối</h1><p>Bạn cần có quyền quản trị tại cửa hàng để xem trang này.</p><a href="/">Về cửa hàng</a></section>;
 return <section><small>QUẢN TRỊ VIÊN</small><h1>Quản trị cửa hàng</h1><p>Ví đang đăng nhập {user.sub}</p><h2>Bộ sưu tập hội viên</h2><ul><li>Thẻ kỹ thuật số</li><li>Ấn bản hội viên</li></ul><a href="/">Về cửa hàng</a></section>
}
