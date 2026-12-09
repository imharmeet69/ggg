#!/usr/bin/env bash
# Cat Royale: one-command server setup for an Oracle Cloud (or any Ubuntu) VM.
#
#   curl -fsSL https://raw.githubusercontent.com/imharmeet69/ggg/main/setup-oracle.sh | sudo bash
#
# Run the same command again later to update the game to the newest files on GitHub.
# Optional settings (put them before "bash"):
#   REPO=https://github.com/you/yourrepo.git  DOMAIN=play.example.com
# With no DOMAIN, you get a free HTTPS address like 140-238-1-2.sslip.io.
set -euo pipefail

REPO="${REPO:-https://github.com/imharmeet69/ggg.git}"
BRANCH="${BRANCH:-main}"
APP_DIR=/opt/cat-royale
DATA_DIR=/var/lib/cat-royale
APP_USER=catroyale
PORT=3000

if [ "$(id -u)" -ne 0 ]; then echo "Please run with sudo."; exit 1; fi
export DEBIAN_FRONTEND=noninteractive
say() { printf '\n\033[1;36m🐾 %s\033[0m\n' "$*"; }

say "Installing system packages"
apt-get update -y
apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https iptables-persistent

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  say "Installing Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

if ! command -v caddy >/dev/null; then
  say "Installing Caddy (web server with automatic HTTPS)"
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

say "Downloading the game from $REPO"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$DATA_DIR"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --depth 1 origin "$BRANCH"
  git -C "$APP_DIR" reset --hard "origin/$BRANCH"
else
  rm -rf "$APP_DIR"
  git clone --depth 1 --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
cd "$APP_DIR"
if [ ! -f index.js ] || [ ! -f package.json ]; then
  echo "index.js / package.json not found in $REPO. Upload all the game files to the repo first."; exit 1
fi
if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi
chown -R "$APP_USER:$APP_USER" "$DATA_DIR"

say "Creating the always-on game service"
cat > /etc/systemd/system/cat-royale.service <<EOF
[Unit]
Description=Cat Royale game server
After=network.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning index.js
Environment=NODE_ENV=production
Environment=PORT=$PORT
Environment=DATA_DIR=$DATA_DIR
Environment=TRUST_PROXY=1
Environment=COOKIE_SECURE=1
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA_DIR
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable cat-royale
systemctl restart cat-royale

say "Opening ports 80 and 443 in the VM firewall"
# Oracle's Ubuntu images block everything except SSH with iptables.
for p in 80 443; do
  iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || iptables -I INPUT -p tcp --dport "$p" -j ACCEPT
done
netfilter-persistent save >/dev/null 2>&1 || true

if [ -z "${DOMAIN:-}" ]; then
  IP="$(curl -fsS https://api.ipify.org || true)"
  if [ -z "$IP" ]; then echo "Could not find this server's public IP. Run again with DOMAIN=..."; exit 1; fi
  DOMAIN="${IP//./-}.sslip.io"   # free name that points at this IP, so HTTPS works
fi

say "Setting up HTTPS for $DOMAIN"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:$PORT
}
EOF
systemctl enable caddy
systemctl restart caddy

sleep 3
if curl -fsS "http://127.0.0.1:$PORT/api/session" >/dev/null; then
  say "Game server is running ✅"
else
  echo "⚠️  The game server did not answer. See the log with: sudo journalctl -u cat-royale -n 50"
fi
cat <<EOF

  🎮 Play here:  https://$DOMAIN

  If the page doesn't open after a minute, open ports 80 and 443 in Oracle Cloud:
  Networking → Virtual cloud networks → your VCN → Security Lists → Default →
  Add Ingress Rules: Source 0.0.0.0/0, TCP, destination ports 80,443.

  Useful commands:
    sudo systemctl status cat-royale      # is it running?
    sudo journalctl -u cat-royale -f      # live log
    (run the install command again)       # update to the newest files on GitHub
  Accounts and stats are saved in $DATA_DIR (back it up now and then).
EOF
