// Khởi động Demo Shop: `npm start`
import { loadConfig } from './config.js';
import { createShop } from './app.js';

const config = loadConfig();
const server = createShop({ config });
server.listen(config.port, config.bindAddress, () => {
  console.log(`Demo Shop: ${config.origin} (BlockAuth: ${config.blockauthUrl}, redirect_uri: ${config.redirectUri})`);
  if (!config.clientId || !config.clientSecret) console.log('  CLIENT_ID / CLIENT_SECRET not set: create the app in the BlockAuth admin page first.');
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
