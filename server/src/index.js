// Điểm khởi động BlockAuth Server: `npm start`
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { RpcRegistry, OfflineRegistry } from './registry.js';
import { SigningKey } from './jwt.js';
import { createApp } from './app.js';

const config = loadConfig();
const store = openDatabase(config.dbPath);
const registry = config.registryAddress
  ? new RpcRegistry({ rpcUrl: config.rpcUrl, address: config.registryAddress, cacheMs: config.registryCacheMs })
  : new OfflineRegistry({ store, adminAddresses: config.adminAddresses });
const signingKey = SigningKey.loadOrCreate(config.signingKeyPath);

const server = createApp({ config, store, registry, signingKey });
server.listen(config.port, config.bindAddress, () => {
  console.log(`BlockAuth Server: ${config.origin} (chain ${config.chainId}, registry ${registry.mode === 'chain' ? config.registryAddress : 'OFFLINE dev mode'})`);
  if (registry.mode === 'offline') {
    console.log(`  Offline mode: every wallet counts as registered; admins = ${config.adminAddresses.join(', ') || '(none, set ADMIN_ADDRESSES)'}`);
  }
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(() => { store.close(); process.exit(0); }));
}
