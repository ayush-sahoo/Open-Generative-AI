#!/usr/bin/env bash
# One-command install on a fresh Ubuntu/Debian server (run as root):
#   curl -fsSL https://raw.githubusercontent.com/ayush-sahoo/Open-Generative-AI/claude/beautiful-curie-dc2i2x/deploy/install.sh | \
#     DOMAIN=video.example.com MUAPI_API_KEY=... bash
# Optional: ANTHROPIC_API_KEY, BRANCH, INSTALL_DIR. Your domain's DNS A record must already point at this server.
set -euo pipefail

: "${DOMAIN:?Set DOMAIN (e.g. video.example.com)}"
: "${MUAPI_API_KEY:?Set MUAPI_API_KEY}"
BRANCH="${BRANCH:-claude/beautiful-curie-dc2i2x}"
INSTALL_DIR="${INSTALL_DIR:-/opt/open-generative-ai}"
REPO="https://github.com/ayush-sahoo/Open-Generative-AI.git"

[ "$(id -u)" = 0 ] || { echo "Run as root (or with sudo)." >&2; exit 1; }

command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
command -v git >/dev/null || apt-get install -y git
command -v openssl >/dev/null || apt-get install -y openssl

if [ -d "$INSTALL_DIR/.git" ]; then
  git -C "$INSTALL_DIR" fetch origin "$BRANCH"
  git -C "$INSTALL_DIR" checkout "$BRANCH"
  git -C "$INSTALL_DIR" pull --ff-only origin "$BRANCH"
  git -C "$INSTALL_DIR" submodule update --init --recursive
else
  git clone --recurse-submodules -b "$BRANCH" "$REPO" "$INSTALL_DIR"
fi
cd "$INSTALL_DIR"

# Keep an existing admin token across re-runs so invites keep working.
ADMIN_TOKEN="$(grep -s '^DIRECTOR_ADMIN_TOKEN=' .env | cut -d= -f2- | tr -d "\"'" || true)"
[ -n "$ADMIN_TOKEN" ] || ADMIN_TOKEN="$(openssl rand -hex 24)"

# Lock the file down BEFORE writing secrets (umask only protects newly created files).
umask 077
touch .env
chown root:root .env
chmod 600 .env
cat > .env <<ENV
DOMAIN=$DOMAIN
MUAPI_API_KEY=$MUAPI_API_KEY
ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY:-}
DIRECTOR_ADMIN_TOKEN=$ADMIN_TOKEN
DIRECTOR_MAX_CONCURRENT=2
ENV

docker compose --project-directory . --env-file .env -f deploy/docker-compose.prod.yml up -d --build

cat <<MSG

Done. Open:  https://$DOMAIN/director
(HTTPS may take a minute to issue; DNS for $DOMAIN must point at this server.)

Your admin token is stored in $INSTALL_DIR/.env (root-only). It is not printed here.
Create an invite code for someone (12 credits):
  cd $INSTALL_DIR && TOKEN=\$(grep '^DIRECTOR_ADMIN_TOKEN=' .env | cut -d= -f2- | tr -d "\"'")
  curl -X POST https://$DOMAIN/api/director/admin -H "x-admin-token: \$TOKEN" \\
    -H 'content-type: application/json' -d '{"label":"Priya","credits":12}'
MSG
