export default {
 async rewrites(){
  const routes=['/','/authorize','/login'].map(source=>({source,destination:'/index.html'}));
  if(process.env.BLOCKAUTH_API_ORIGIN) routes.push({source:'/api/:path*',destination:process.env.BLOCKAUTH_API_ORIGIN.replace(/\/$/,'')+'/api/:path*'});
  return routes;
 }
};
