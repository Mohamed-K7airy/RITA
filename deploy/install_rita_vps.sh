#!/usr/bin/env bash
# ==============================================================================
# RITA Full-Stack Zero-Conflict VPS Installer (Ubuntu 24.04 LTS)
#   - Target dir: /opt/rita (completely isolated from existing VPS projects)
#   - NO swap modifications
#   - Auto-verifies free loopback ports before binding (defaults: 5100, 8100, 8765)
#   - Option A domains:
#       https://rita.mohamed-khairy.tech      -> 3D Neobrutalist Landing + Live 7-Agent Simulator
#       https://app.rita.mohamed-khairy.tech  -> Full RITA SaaS App (apps/web + Rita-Backend + apps/api)
#   - Never touches existing Nginx vhosts (e.g. mat3amy.mohamed-khairy.tech)
# ==============================================================================
set -euo pipefail

REPO_URL="${RITA_REPO_URL:-https://github.com/Mohamed-K7airy/RITA.git}"
INSTALL_DIR="/opt/rita"
LANDING_DOMAIN="${RITA_LANDING_DOMAIN:-rita.mohamed-khairy.tech}"
APP_DOMAIN="${RITA_APP_DOMAIN:-app.rita.mohamed-khairy.tech}"

# Find guaranteed-free localhost ports (never colliding with existing projects)
pick_free_port() {
  local start_port="$1"
  local p="$start_port"
  while ss -tlnH "sport = :${p}" 2>/dev/null | grep -q ":${p}"; do
    p=$((p + 1))
  done
  echo "$p"
}

BACKEND_PORT="${RITA_BACKEND_PORT:-$(pick_free_port 5100)}"
AI_API_PORT="${RITA_AI_API_PORT:-$(pick_free_port 8100)}"
LANDING_PORT="${RITA_LANDING_PORT:-$(pick_free_port 8765)}"

echo "================================================================"
echo "  RITA Zero-Conflict VPS Deployment"
echo "  Install Dir  : ${INSTALL_DIR}"
echo "  Landing URL  : https://${LANDING_DOMAIN} -> 127.0.0.1:${LANDING_PORT}"
echo "  App URL      : https://${APP_DOMAIN} -> 127.0.0.1:${BACKEND_PORT} + ${AI_API_PORT}"
echo "================================================================"

# 1. Clone or pull repository safely into /opt/rita
if [[ -d "${INSTALL_DIR}/.git" ]]; then
  echo "[1/7] Updating existing repo in ${INSTALL_DIR}..."
  git -C "${INSTALL_DIR}" fetch origin main
  git -C "${INSTALL_DIR}" reset --hard origin/main
else
  echo "[1/7] Cloning repository into ${INSTALL_DIR}..."
  git clone --branch main "${REPO_URL}" "${INSTALL_DIR}"
fi

# 2. Verify required runtimes (install only what's missing, never touch existing configs)
echo "[2/7] Checking runtimes (python3-venv, nginx, certbot, node)..."
MISSING_PKGS=()
command -v git >/dev/null || MISSING_PKGS+=(git)
command -v nginx >/dev/null || MISSING_PKGS+=(nginx)
command -v certbot >/dev/null || MISSING_PKGS+=(certbot python3-certbot-nginx)
python3 -m venv --help >/dev/null 2>&1 || MISSING_PKGS+=(python3-venv)

if [[ ${#MISSING_PKGS[@]} -gt 0 ]]; then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${MISSING_PKGS[@]}"
fi

if ! command -v node >/dev/null || [[ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]]; then
  echo "Installing Node.js 20 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs
fi

# 3. Setup isolated Python virtualenv in /opt/rita/.venv
echo "[3/7] Setting up isolated Python virtualenv..."
if [[ ! -d "${INSTALL_DIR}/.venv" ]]; then
  python3 -m venv "${INSTALL_DIR}/.venv"
fi
"${INSTALL_DIR}/.venv/bin/pip" install -q --upgrade pip
"${INSTALL_DIR}/.venv/bin/pip" install -q --prefer-binary \
  fastapi uvicorn pydantic python-dotenv httpx scipy numpy polars fastexcel \
  langgraph langgraph-checkpoint-postgres 'sqlalchemy[asyncio]' asyncpg \
  'psycopg[binary,pool]' litellm pyyaml python-docx docxtpl

# 4. Install Rita-Backend production dependencies & build apps/web if dist/ missing
echo "[4/7] Installing Rita-Backend dependencies..."
npm --prefix "${INSTALL_DIR}/Rita-Backend" ci --omit=dev --no-audit --no-fund

if [[ ! -f "${INSTALL_DIR}/apps/web/dist/index.html" ]]; then
  echo "[4b/7] Building apps/web frontend..."
  npm --prefix "${INSTALL_DIR}/apps/web" ci --no-audit --no-fund
  NODE_OPTIONS="--max-old-space-size=1536" npm --prefix "${INSTALL_DIR}/apps/web" run build
fi

# 5. Ensure .env files exist (never overwrite user-provided .env files!)
echo "[5/7] Checking production .env files..."
if [[ ! -f "${INSTALL_DIR}/.env" ]]; then
  cat > "${INSTALL_DIR}/.env" <<EOF
RITA_USE_MULTI_AGENT=true
RITA_ENABLE_LLM_CRITIC=true
RITA_AGENT_LLM=groq/openai/gpt-oss-120b
RITA_AGENT_TEMPERATURE=0.2
RITA_AGENT_TIMEOUT=45.0
RITA_CORS_ORIGINS=https://${LANDING_DOMAIN},https://${APP_DOMAIN}
GROQ_API_KEY=${GROQ_API_KEY:-}
OR_SERVICE_TOKEN=${OR_SERVICE_TOKEN:-}
OR_HMAC_SECRET=${OR_HMAC_SECRET:-}
EOF
  chmod 600 "${INSTALL_DIR}/.env"
  echo "  -> Created ${INSTALL_DIR}/.env (make sure GROQ_API_KEY, OR_SERVICE_TOKEN, OR_HMAC_SECRET are filled!)"
fi

if [[ ! -f "${INSTALL_DIR}/Rita-Backend/.env" ]]; then
  cp "${INSTALL_DIR}/Rita-Backend/.env.example" "${INSTALL_DIR}/Rita-Backend/.env"
  chmod 600 "${INSTALL_DIR}/Rita-Backend/.env"
  echo "  -> Created ${INSTALL_DIR}/Rita-Backend/.env from template (fill production secrets!)"
fi

# Ensure Rita-Backend/.env uses our isolated ports & production origins
python3 - "${INSTALL_DIR}/Rita-Backend/.env" "${BACKEND_PORT}" "${AI_API_PORT}" "https://${APP_DOMAIN}" "https://${LANDING_DOMAIN}" <<'PY'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
b_port, ai_port, app_url, land_url = sys.argv[2:6]
lines = p.read_text(encoding="utf-8").splitlines() if p.exists() else []
updates = {
    "NODE_ENV": "production",
    "PORT": b_port,
    "TRUST_PROXY": "1",
    "CORS_ORIGINS": f"{app_url},{land_url}",
    "APP_BASE_URL": app_url,
    "OR_SERVICE_URL": f"http://127.0.0.1:{ai_port}",
}
seen = set()
out = []
for line in lines:
    if "=" in line and not line.lstrip().startswith("#"):
        k = line.split("=", 1)[0].strip()
        if k in updates:
            out.append(f"{k}={updates[k]}")
            seen.add(k)
            continue
    out.append(line)
for k, v in updates.items():
    if k not in seen:
        out.append(f"{k}={v}")
p.write_text("\n".join(out) + "\n", encoding="utf-8")
PY

# 6. Install 3 isolated systemd services with strict MemoryMax caps (protects other VPS sites!)
echo "[6/7] Installing isolated systemd services..."

cat > /etc/systemd/system/rita-ai-api.service <<EOF
[Unit]
Description=RITA Python AI & OR Core Service
After=network.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${INSTALL_DIR}/.env
ExecStart=${INSTALL_DIR}/.venv/bin/uvicorn apps.api.main:app --host 127.0.0.1 --port ${AI_API_PORT} --workers 1
Restart=always
RestartSec=3
MemoryMax=768M

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/rita-backend.service <<EOF
[Unit]
Description=RITA Node.js SaaS Backend
After=network.target rita-ai-api.service

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}/Rita-Backend
EnvironmentFile=${INSTALL_DIR}/Rita-Backend/.env
ExecStart=/usr/bin/node ${INSTALL_DIR}/Rita-Backend/server.js
Restart=always
RestartSec=3
MemoryMax=512M

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/rita-landing.service <<EOF
[Unit]
Description=RITA 3D Presentation Landing & Live 7-Agent Simulator
After=network.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${INSTALL_DIR}/.env
Environment=RITA_LANDING_PORT=${LANDING_PORT}
ExecStart=${INSTALL_DIR}/.venv/bin/python ${INSTALL_DIR}/Landing/server.py
Restart=always
RestartSec=3
MemoryMax=512M

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now rita-ai-api.service rita-backend.service rita-landing.service

# 7. Dedicated Nginx vHosts (tested with nginx -t before reload — zero impact on other sites!)
echo "[7/7] Configuring Nginx virtual hosts for ${LANDING_DOMAIN} and ${APP_DOMAIN}..."

cat > "/etc/nginx/sites-available/${LANDING_DOMAIN}" <<EOF
server {
    listen 80;
    server_name ${LANDING_DOMAIN};

    client_max_body_size 10m;

    location /api/sessions/ {
        proxy_pass http://127.0.0.1:${LANDING_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 300s;
    }

    location / {
        proxy_pass http://127.0.0.1:${LANDING_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF

cat > "/etc/nginx/sites-available/${APP_DOMAIN}" <<EOF
server {
    listen 80;
    server_name ${APP_DOMAIN};

    root ${INSTALL_DIR}/apps/web/dist;
    index index.html;
    client_max_body_size 25m;

    location /api/ {
        proxy_pass http://127.0.0.1:${BACKEND_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 300s;
    }

    location /health {
        proxy_pass http://127.0.0.1:${BACKEND_PORT}/health;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:${BACKEND_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 300s;
    }

    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
EOF

ln -sfn "/etc/nginx/sites-available/${LANDING_DOMAIN}" "/etc/nginx/sites-enabled/${LANDING_DOMAIN}"
ln -sfn "/etc/nginx/sites-available/${APP_DOMAIN}" "/etc/nginx/sites-enabled/${APP_DOMAIN}"

nginx -t
systemctl reload nginx

echo "Issuing free HTTPS certificates via Certbot (if DNS already resolved)..."
certbot --nginx --non-interactive --agree-tos --register-unsafely-without-email --redirect \
  -d "${LANDING_DOMAIN}" -d "${APP_DOMAIN}" || \
  echo "Certbot skipped (re-run once DNS propagates: certbot --nginx -d ${LANDING_DOMAIN} -d ${APP_DOMAIN})"

echo "================================================================"
echo "  DONE! Check service status:"
systemctl is-active rita-ai-api rita-backend rita-landing nginx
echo "  Landing : https://${LANDING_DOMAIN}"
echo "  App     : https://${APP_DOMAIN}"
echo "================================================================"
