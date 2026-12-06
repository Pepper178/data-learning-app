#!/usr/bin/env bash
# SSH: keys only, no root login. Run on the VM with sudo, AFTER you have logged in once
# with your SSH key (see docs/runbooks/deploy.md, "SSH keys only").
#   sudo ./ssh-hardening.sh
# Safe against lock-out: refuses to run unless the calling user has an authorized key,
# validates the new config with `sshd -t` before reloading, and keeps your current session.
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "run with sudo" >&2; exit 1; }
user=${SUDO_USER:?run with sudo from your own account, not as root}
home=$(getent passwd "$user" | cut -d: -f6)
keys="$home/.ssh/authorized_keys"

if ! grep -q -E '^(ssh-|ecdsa-|sk-)' "$keys" 2>/dev/null; then
  echo "refusing: $keys has no SSH key. Add your key and log in with it first." >&2
  exit 1
fi

conf=/etc/ssh/sshd_config.d/00-hardening.conf
# 00- sorts before the distribution's files (e.g. 50-cloud-init.conf); sshd keeps the
# first value it reads for each option.
cat > "$conf" <<'CONF'
# Managed by deploy/ssh-hardening.sh
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PermitEmptyPasswords no
AuthenticationMethods publickey
MaxAuthTries 3
X11Forwarding no
CONF
chmod 644 "$conf"

if ! sshd -t; then
  rm -f "$conf"
  echo "sshd rejected the config; removed it, nothing changed" >&2
  exit 1
fi
systemctl reload ssh

echo "== effective settings"
sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin|authenticationmethods|maxauthtries|x11forwarding) '
echo "Done. Keep this session open and test a NEW login with your key before closing it."
