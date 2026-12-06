#!/usr/bin/env bash
# VM baseline for the stack (Ubuntu 24.04). Idempotent: safe to run again.
# Review before running. Run as a sudo-capable user, from a console or an SSH session
# on the LAN (the firewall keeps SSH open from LAN_CIDR only):
#   sudo LAN_CIDR=192.168.254.0/24 ./vm-setup.sh
#
# What it does:
#   1. Docker Engine + Compose plugin from Docker's apt repository (skipped if present)
#   2. ufw: deny all inbound, allow SSH from LAN_CIDR only (if k3s runs here: also its
#      pod/service networks, and its API + NodePorts from the LAN unless K3S_LAN_ACCESS=no)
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
  # Keep the existing settings; add only the log options.
  cp -p "$daemon" "$daemon.bak.$(date +%Y%m%d%H%M%S)"
  python3 - "$daemon" <<'PY'
import json, sys
path = sys.argv[1]
with open(path) as f:
    conf = json.load(f)
conf.setdefault("log-driver", "json-file")
conf.setdefault("log-opts", {}).update({"max-size": "10m", "max-file": "5"})
with open(path, "w") as f:
    json.dump(conf, f, indent=2)
    f.write("\n")
PY
  echo "   added log rotation to $daemon (backup kept); restarting Docker"
  systemctl restart docker
fi

echo "== firewall (ufw)"
ufw default deny incoming
ufw default allow outgoing
ufw allow from "$LAN_CIDR" to any port 22 proto tcp comment 'SSH from LAN'

# k3s on the same VM (owner's other workloads): its pods and services must reach the
# host (API server, kubelet, DNS), as k3s documents for ufw. K3S_LAN_ACCESS=yes (the
# default when k3s runs) also keeps the API server and NodePorts reachable from the LAN.
if systemctl is-active --quiet k3s; then
  echo "   k3s detected: allowing its pod and service networks"
  ufw allow from "${K3S_POD_CIDR:-10.42.0.0/16}" comment 'k3s pods'
  ufw allow from "${K3S_SERVICE_CIDR:-10.43.0.0/16}" comment 'k3s services'
  if [ "${K3S_LAN_ACCESS:-yes}" = yes ]; then
    ufw allow from "$LAN_CIDR" to any port 6443 proto tcp comment 'k3s API from LAN'
    ufw allow from "$LAN_CIDR" to any port 30000:32767 proto tcp comment 'k3s NodePorts from LAN'
  fi
fi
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
