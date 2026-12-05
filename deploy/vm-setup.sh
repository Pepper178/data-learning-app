#!/usr/bin/env bash
# VM baseline for the stack (Ubuntu 24.04). Idempotent: safe to run again.
# Review before running. Run as a sudo-capable user, from a console or an SSH session
# on the LAN (the firewall keeps SSH open from LAN_CIDR only):
#   sudo LAN_CIDR=192.168.254.0/24 ./vm-setup.sh
#
# What it does:
#   1. Docker Engine + Compose plugin from Docker's apt repository (skipped if present)
#   2. ufw: deny all inbound, allow SSH from LAN_CIDR only
#   3. Published container ports: only LAN_CIDR may reach them (DOCKER-USER chain;
#      Docker's own rules bypass ufw). Prod publishes 127.0.0.1:80 only; this also
#      covers owner-only ports from compose.local.yaml.
#   4. unattended-upgrades (security updates), time sync, Docker log rotation
#   5. a non-root deploy user (DEPLOY_USER, default `deploy`) in the docker group
set -euo pipefail

LAN_CIDR=${LAN_CIDR:?set LAN_CIDR, e.g. LAN_CIDR=192.168.254.0/24}
DEPLOY_USER=${DEPLOY_USER:-deploy}
[ "$(id -u)" -eq 0 ] || { echo "run with sudo" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== packages"
apt-get update -q
apt-get install -y -q ca-certificates curl ufw unattended-upgrades systemd-timesyncd

echo "== Docker Engine + Compose plugin"
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

echo "== Docker log rotation"
daemon=/etc/docker/daemon.json
want='{"log-driver": "json-file", "log-opts": {"max-size": "10m", "max-file": "5"}}'
if [ ! -f "$daemon" ]; then
  echo "$want" > "$daemon"
  echo "   wrote $daemon; restarting Docker (running containers restart with it)"
  systemctl restart docker
elif ! grep -q '"max-size"' "$daemon"; then
  echo "   $daemon exists without log rotation: add this by hand, then restart Docker:"
  echo "   $want"
fi

echo "== firewall (ufw)"
ufw default deny incoming
ufw default allow outgoing
ufw allow from "$LAN_CIDR" to any port 22 proto tcp comment 'SSH from LAN'
ufw --force enable

echo "== published container ports: LAN only"
# Runs before Docker's own forwarding rules. Replies to connections that containers
# opened (cloudflared → Cloudflare) are allowed; new inbound connections to any
# published port must come from the LAN or from the VM itself.
rules=/etc/ufw/after.rules
marker='# learn: DOCKER-USER'
if ! grep -q "$marker" "$rules"; then
  cat >> "$rules" <<RULES

$marker (added by deploy/vm-setup.sh)
*filter
:DOCKER-USER - [0:0]
-A DOCKER-USER -m conntrack --ctstate RELATED,ESTABLISHED -j RETURN
-A DOCKER-USER -s $LAN_CIDR -j RETURN
-A DOCKER-USER -s 127.0.0.0/8 -j RETURN
-A DOCKER-USER -s 172.16.0.0/12 -j RETURN
-A DOCKER-USER -m conntrack --ctstate NEW -j DROP
-A DOCKER-USER -j RETURN
COMMIT
RULES
  ufw reload
fi

echo "== unattended security upgrades"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'APT'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
APT
systemctl enable --now unattended-upgrades

echo "== time sync"
systemctl enable --now systemd-timesyncd
timedatectl set-ntp true

echo "== deploy user"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$DEPLOY_USER"
fi
usermod -aG docker "$DEPLOY_USER"

echo "== done"
ufw status verbose
