import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
const dest=new URL('./public/',import.meta.url);
await mkdir(dest,{recursive:true});
await cp(new URL('../dist/',import.meta.url),dest,{recursive:true});
const configFile=new URL('config.js',dest);
const original=await readFile(configFile,'utf8');
const env={registry:process.env.REGISTRY_ADDRESS,shopUrl:process.env.SHOP_URL,chainId:process.env.CHAIN_ID?Number(process.env.CHAIN_ID):undefined};
await writeFile(configFile,original+'\nObject.assign(config,'+JSON.stringify(env)+');\n');
