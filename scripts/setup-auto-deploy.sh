#!/usr/bin/env bash
# One-time setup, run as root ON THE SERVER from the site's checkout:
#   bash scripts/setup-auto-deploy.sh
# It creates an SSH key that can only run scripts/deploy.sh, then prints exactly what to
# enter in GitHub (Settings -> Secrets and variables -> Actions), including this server's
# public IP, so DEPLOY_HOST always matches the machine the site is on.
set -Eeuo pipefail

die() { printf 'Setup failed: %s\n' "$*" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || die "run as root"

APP_DIR="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)"
DEPLOY_SCRIPT="$APP_DIR/scripts/deploy.sh"
KEY="/root/.ssh/gifs_actions_deploy"
AUTH="/root/.ssh/authorized_keys"
[[ -f "$DEPLOY_SCRIPT" ]] || die "$DEPLOY_SCRIPT not found; run 'git pull' in $APP_DIR first"
chmod 700 "$DEPLOY_SCRIPT"

# --- 1. Which server is this? ------------------------------------------------------
public_ip="$(curl -4 -fsS --max-time 5 https://api.ipify.org || curl -4 -fsS --max-time 5 https://ifconfig.me || true)"
local_ips="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+\.' | tr '\n' ' ')"
ssh_port="$(sshd -T 2>/dev/null | awk '/^port /{print $2; exit}')"
ssh_port="${ssh_port:-22}"
[[ -n "$public_ip" ]] || die "could not detect the public IP (no internet access?)"

# --- 2. Deploy key, restricted to the deploy script --------------------------------
install -m 700 -d /root/.ssh
if [[ ! -f "$KEY" ]]; then
  ssh-keygen -q -t ed25519 -f "$KEY" -N "" -C "github-actions-gifs-deploy"
fi
pub="$(cat "$KEY.pub")"
line="command=\"$DEPLOY_SCRIPT\",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty $pub"
touch "$AUTH"; chmod 600 "$AUTH"
# Replace any older entry for this key (e.g. one pointing at an old folder).
key_body="$(awk '{print $2}' "$KEY.pub")"
grep -vF "$key_body" "$AUTH" > "$AUTH.tmp" || true
printf '%s\n' "$line" >> "$AUTH.tmp"
mv "$AUTH.tmp" "$AUTH"; chmod 600 "$AUTH"

# --- 3. Host key lines, read locally (trusted: we are on the server) ---------------
known_hosts=""
for f in /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub; do
  [[ -f "$f" ]] || continue
  host="$public_ip"; [[ "$ssh_port" != 22 ]] && host="[$public_ip]:$ssh_port"
  known_hosts+="$host $(awk '{print $1" "$2}' "$f")"$'\n'
done

cat <<EOF

================================================================================
 This server
   Public IP : $public_ip
   Local IPs : ${local_ips:-?}
   SSH port  : $ssh_port
   Site dir  : $APP_DIR
   Branch    : $(git -C "$APP_DIR" branch --show-current) at $(git -C "$APP_DIR" rev-parse --short HEAD)

 If GitHub's DEPLOY_HOST is not $public_ip, deployments go to another machine.

 In GitHub -> Kodemapa/lms-radio -> Settings -> Secrets and variables -> Actions:

 VARIABLES tab
   DEPLOY_HOST = $public_ip
   DEPLOY_PORT = $ssh_port        (a variable, not a secret; delete the DEPLOY_PORT secret)

 SECRETS tab
   DEPLOY_KNOWN_HOSTS = the lines between the markers:
----- BEGIN DEPLOY_KNOWN_HOSTS -----
${known_hosts%$'\n'}
----- END DEPLOY_KNOWN_HOSTS -----

   DEPLOY_SSH_KEY = the full private key printed by:
       cat $KEY
   (copy everything, including the BEGIN and END lines; never share it elsewhere)

 Then: GitHub -> Actions -> Deploy -> Run workflow, and watch it finish green.
================================================================================
EOF
