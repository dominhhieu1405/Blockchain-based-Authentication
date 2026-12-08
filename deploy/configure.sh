#!/usr/bin/env bash
# Ghi file .env cho BlockAuth Server và Demo Shop, cài thư viện, cài service. Chạy bằng root sau khi đã chép code vào /opt/blockauth.
#   bash configure.sh <tên-miền> <REGISTRY_ADDRESS> [RPC_URL]
# Biến môi trường tùy chọn (khi VPS đã có web server khác, ví dụ nginx/aaPanel):
#   AUTH_HOST, SHOP_HOST   tên miền đầy đủ (mặc định auth.<tên-miền>, shop.<tên-miền>)
#   SERVER_PORT, SHOP_PORT cổng nội bộ 127.0.0.1 (mặc định 3001, 3000)
#   NODE_BIN               đường dẫn node (mặc định node trong PATH)
#   PROXY=none             không cài Caddyfile; tự cấu hình reverse proxy tới hai cổng trên
# Bí mật (SESSION_SECRET) được tạo ngẫu nhiên ngay trên máy và không in ra; chạy lại không đổi bí mật đã có.
set -euo pipefail
DOMAIN="${1:?Usage: configure.sh <domain> <registry-address> [rpc-url]}"
REGISTRY="${2:?registry address required}"
RPC="${3:-https://ethereum-sepolia-rpc.publicnode.com}"
APP=/opt/blockauth
AUTH_HOST="${AUTH_HOST:-auth.$DOMAIN}"
SHOP_HOST="${SHOP_HOST:-shop.$DOMAIN}"
SERVER_PORT="${SERVER_PORT:-3001}"
SHOP_PORT="${SHOP_PORT:-3000}"
NODE_BIN="${NODE_BIN:-$(command -v node)}"
PROXY="${PROXY:-caddy}"
export PATH="$(dirname "$NODE_BIN"):$PATH"
as_app() { sudo -u blockauth env "PATH=$PATH" "$@"; }

secret() { node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"; }
set_kv() { # file key value
  if grep -q "^$2=" "$1"; then sed -i "s|^$2=.*|$2=$3|" "$1"; else echo "$2=$3" >> "$1"; fi
}
get_kv() { grep -m1 "^$2=" "$1" 2>/dev/null | cut -d= -f2- || true; }

S="$APP/server/.env"
[ -f "$S" ] || cp "$APP/server/.env.example" "$S"
set_kv "$S" PORT "$SERVER_PORT"
set_kv "$S" BIND_ADDRESS 127.0.0.1
set_kv "$S" PUBLIC_ORIGIN "https://$AUTH_HOST"
set_kv "$S" SHOP_URL "https://$SHOP_HOST"
set_kv "$S" CHAIN_ID 11155111
set_kv "$S" RPC_URL "$RPC"
set_kv "$S" REGISTRY_ADDRESS "$REGISTRY"
set_kv "$S" TRUST_PROXY cloudflare
set_kv "$S" DATABASE_PATH ./data/blockauth.db
set_kv "$S" SIGNING_KEY_PATH ./data/signing-key.pem
set_kv "$S" STATIC_DIR ../dist
[ -n "$(get_kv "$S" SESSION_SECRET)" ] || set_kv "$S" SESSION_SECRET "$(secret)"

D="$APP/demo-shop/.env"
[ -f "$D" ] || cp "$APP/demo-shop/.env.example" "$D"
set_kv "$D" PORT "$SHOP_PORT"
set_kv "$D" BIND_ADDRESS 127.0.0.1
set_kv "$D" PUBLIC_ORIGIN "https://$SHOP_HOST"
set_kv "$D" BLOCKAUTH_URL "https://$AUTH_HOST"
[ -n "$(get_kv "$D" SESSION_SECRET)" ] || set_kv "$D" SESSION_SECRET "$(secret)"

chown blockauth:blockauth "$S" "$D"
chmod 600 "$S" "$D"

chown -R blockauth:blockauth "$APP"

echo "==> npm ci (server)"
cd "$APP/server" && as_app npm ci --omit=dev --no-audit --no-fund --silent

echo "==> Services"
for unit in blockauth-server blockauth-shop; do
  sed "s|/usr/bin/node|$NODE_BIN|" "$APP/deploy/$unit.service" > "/etc/systemd/system/$unit.service"
  chmod 644 "/etc/systemd/system/$unit.service"
done
if [ "$PROXY" = caddy ]; then install -m 644 "$APP/deploy/Caddyfile" /etc/caddy/Caddyfile; fi
systemctl daemon-reload
systemctl enable --now blockauth-server >/dev/null
systemctl restart blockauth-server
[ "$PROXY" = caddy ] && systemctl reload-or-restart caddy
if [ -n "$(get_kv "$D" CLIENT_ID)" ]; then
  systemctl enable --now blockauth-shop >/dev/null && systemctl restart blockauth-shop
else
  echo "Demo Shop not started yet: create the app first ->"
  echo "  cd $APP/server && sudo -u blockauth env PATH=$PATH NODE_ENV=production npm run create-app -- --name \"Demo Shop\" --redirect https://$SHOP_HOST/callback --write-env ../demo-shop/.env"
fi
sleep 1
systemctl --no-pager --lines=3 status blockauth-server | head -5
