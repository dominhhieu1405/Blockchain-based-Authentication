// Public browser configuration. Keep credentials on the server.
// Khi chạy qua BlockAuth Server, /config.js được máy chủ sinh từ .env (CHAIN_ID, REGISTRY_ADDRESS, SHOP_URL)
// và thay thế file này. File này chỉ dùng khi mở dist/ bằng một máy chủ tĩnh khác.
export const config = {
  chainId: 11155111,
  registry: "",
  shopUrl: ""
};
