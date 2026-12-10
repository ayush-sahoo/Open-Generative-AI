# Video Director (invite-only platform)

Self-hosted page at `/director`: brief → keyframes (nano-banana-pro) → Seedance 2 clips → ffmpeg stitch + captions → MP4.
Access is by **invite code**. Each code has a credit balance; **1 credit = 1 clip** (a 3-caption video costs 3).
Failed videos are refunded automatically.

## Configure (`.env`)

| Variable | Purpose |
|---|---|
| `MUAPI_API_KEY` | Your MuAPI key (server-side only). Every generation spends *your* credits. |
| `DIRECTOR_ADMIN_TOKEN` | Secret (16+ chars) for creating invites. Admin API is disabled without it. |
| `ANTHROPIC_API_KEY` | Optional. Claude writes the shot list and captions; falls back to a template. |
| `DIRECTOR_MAX_CONCURRENT` | Max videos generating at once, server-wide (default 2). Each user may run one at a time. |
| `DIRECTOR_DATA_DIR` | Where `db.json` and videos live (Docker: the `/data` volume). |

## Run

```bash
git clone --recurse-submodules <repo> && cd Open-Generative-AI
cp .env.example .env     # fill in the keys
docker compose up -d --build   # http://localhost:3001/director
```
Put Caddy/Nginx in front for HTTPS. Back up the `director-data` volume.

## One-command production install (Ubuntu/Debian VPS)

Point your domain's DNS A record at the server, then as root:

```bash
curl -fsSL https://raw.githubusercontent.com/ayush-sahoo/Open-Generative-AI/claude/beautiful-curie-dc2i2x/deploy/install.sh | \
  DOMAIN=video.example.com MUAPI_API_KEY=your_key bash
```
It installs Docker, clones the repo, writes `.env` (generating `DIRECTOR_ADMIN_TOKEN`), and starts the app behind Caddy with automatic HTTPS
(`deploy/docker-compose.prod.yml`). It prints your URL, the admin token and a ready-to-run invite command. Re-running updates in place.
Ports 80 and 443 must be open. Once this branch is merged, change `BRANCH` (or the URL) to `main`.

## Manage invites

```bash
# create (the code is shown once — only its hash is stored)
curl -X POST https://your.site/api/director/admin -H "x-admin-token: $DIRECTOR_ADMIN_TOKEN" \
  -H 'content-type: application/json' -d '{"label":"Priya","credits":12}'

# list balances
curl https://your.site/api/director/admin -H "x-admin-token: $DIRECTOR_ADMIN_TOKEN"

# add credits / revoke
curl -X POST https://your.site/api/director/admin -H "x-admin-token: $DIRECTOR_ADMIN_TOKEN" \
  -H 'content-type: application/json' -d '{"id":"<invite id>","addCredits":5}'
curl -X POST ... -d '{"id":"<invite id>","revoked":true}'
```

## Limits
- Single-process: state is a JSON file, so run one container. A restart fails any in-flight video and refunds it.
- Users see only their own videos. Invite codes act as passwords, so treat them as such.
- Audio comes from Seedance's native sound; there is no separate voiceover/music step.
- No payments: you cover all MuAPI cost. Budget credits per invite accordingly.
