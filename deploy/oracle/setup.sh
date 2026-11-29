#!/usr/bin/env bash
# One-time setup of the Finance Home backend on an Oracle Cloud Always Free
# Ubuntu VM (Singapore region). Run as the default "ubuntu" user:
#
#   curl -fsSL https://raw.githubusercontent.com/baka2496/finance-home/main/deploy/oracle/setup.sh | bash
#
# Why: Binance blocks by IP address, and Render's free plan shares its outbound
# addresses with other customers, so Binance syncs kept getting banned for
# days. This VM has its own public IP. It also never sleeps.
#
# This script never asks for or stores secrets in Git. Fill them in afterwards
# with: sudo finance-home-env
set -euo pipefail

REPO_URL="https://github.com/baka2496/finance-home.git"
APP_DIR="/opt/finance-home"
ENV_DIR="/etc/finance-home"
APP_USER="finance"

sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y git curl debian-keyring debian-archive-keyring apt-transport-https iptables-persistent

# Caddy gives the API a free HTTPS certificate (Let's Encrypt).
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y caddy
fi

# Oracle's Ubuntu images reject everything except SSH in iptables. Open 80/443.
for port in 80 443; do
  if ! sudo iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null; then
    sudo iptables -I INPUT 5 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
  fi
done
sudo netfilter-persistent save

id "$APP_USER" >/dev/null 2>&1 || sudo useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"

if [ ! -d "$APP_DIR/.git" ]; then
  sudo git clone --branch main "$REPO_URL" "$APP_DIR"
fi
sudo chown -R "$APP_USER:$APP_USER" "$APP_DIR"

# Same Python as Render (3.11), installed with uv so the OS Python is untouched.
if [ ! -x /usr/local/bin/uv ]; then
  curl -LsSf https://astral.sh/uv/install.sh | sudo env UV_INSTALL_DIR=/usr/local/bin INSTALLER_NO_MODIFY_PATH=1 sh
fi
sudo -u "$APP_USER" env UV_PYTHON_INSTALL_DIR="$APP_DIR/.python" /usr/local/bin/uv venv --python 3.11 "$APP_DIR/.venv" --allow-existing
sudo -u "$APP_USER" env VIRTUAL_ENV="$APP_DIR/.venv" /usr/local/bin/uv pip install -r "$APP_DIR/backend/requirements.txt"

sudo install -d -m 700 "$ENV_DIR"
if [ ! -f "$ENV_DIR/env" ]; then
  sudo install -m 600 /dev/null "$ENV_DIR/env"
fi
sudo install -m 755 "$APP_DIR/deploy/oracle/finance-home-env" /usr/local/bin/finance-home-env
sudo install -m 755 "$APP_DIR/deploy/oracle/finance-home-update" /usr/local/bin/finance-home-update
sudo install -m 755 "$APP_DIR/deploy/oracle/finance-home-hourly-sync" /usr/local/bin/finance-home-hourly-sync
for unit in finance-home.service finance-home-update.service finance-home-update.timer \
            finance-home-hourly-sync.service finance-home-hourly-sync.timer; do
  sudo install -m 644 "$APP_DIR/deploy/oracle/$unit" "/etc/systemd/system/$unit"
done

public_ip="$(curl -fsS https://api.ipify.org)"
domain="${public_ip//./-}.sslip.io"
sed "s/{{DOMAIN}}/$domain/" "$APP_DIR/deploy/oracle/Caddyfile" | sudo tee /etc/caddy/Caddyfile >/dev/null

sudo systemctl daemon-reload
sudo systemctl enable finance-home.service finance-home-update.timer finance-home-hourly-sync.timer
sudo systemctl start finance-home-update.timer finance-home-hourly-sync.timer
sudo systemctl reload-or-restart caddy

echo
echo "Setup done. API address: https://$domain"
echo "Next: sudo finance-home-env   (copy the values from Render), then the backend starts."
