import {cp,rename} from 'node:fs/promises';
const dest=new URL('./packages/nextjs/public/',import.meta.url);
await cp(new URL('../dist/',import.meta.url),dest,{recursive:true});
await rename(new URL('index.html',dest),new URL('blockauth-index.html',dest));
