#!/usr/bin/env bash
# Cài đặt VPS Ubuntu (22.04/24.04) cho BlockAuth. Chạy bằng root, chạy lại nhiều lần không sao.
#   bash setup-vps.sh <tên-miền>      ví dụ: bash setup-vps.sh example.com
set -euo pipefail
DOMAIN="${1:?Usage: setup-vps.sh <domain>}"
APP=/opt/blockauth
export DEBIAN_FRONTEND=noninteractive

echo "==> Packages"
apt-get update -qq
apt-get install -y -qq curl ca-certificates gnupg ufw debian-keyring debian-archive-keyring apt-transport-https >/dev/null

if ! node -v 2>/dev/null | grep -qE '^v(2[4-9]|[3-9][0-9])\.'; then
  echo "==> Node.js 24"
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
node -v

if ! command -v caddy >/dev/null; then
  echo "==> Caddy"
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi
caddy version

echo "==> User and folders"
id blockauth >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin blockauth
mkdir -p "$APP/server/data"
chown -R blockauth:blockauth "$APP"
chmod 700 "$APP/server/data"

echo "==> Firewall: SSH from anywhere, HTTP/HTTPS only from Cloudflare"
ufw --force reset >/dev/null
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null
for range in $(curl -fsSL https://www.cloudflare.com/ips-v4) $(curl -fsSL https://www.cloudflare.com/ips-v6); do
  ufw allow proto tcp from "$range" to any port 80,443 comment cloudflare >/dev/null
done
ufw --force enable >/dev/null
ufw status | head -5

echo "==> Caddy config"
echo "DOMAIN=$DOMAIN" > /etc/default/caddy
mkdir -p /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/default/caddy\n' > /etc/systemd/system/caddy.service.d/domain.conf
echo "Done. Next: upload the code, then run deploy/configure.sh"
