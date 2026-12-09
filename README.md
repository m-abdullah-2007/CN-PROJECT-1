# SecureChat

A real-time campus messaging app with a React frontend, a FastAPI backend, PostgreSQL, and Nginx. Users register, join channels, send direct messages, and see delivery status. Admins can delete messages and ban users. Messages are encrypted at rest.

**Team:** `bscs25017` (Abdullah) and `bscs25109` (Abu Bakar)

## Run locally (development)

**Requirements:** Python 3.11+, Node.js 20+, Git.

### 1. Backend

```bash
cd backend
python3 -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env              # then fill in the values below
```

Set these in `backend/.env`:

```
DATABASE_URL=sqlite:///./dev.db
JWT_SECRET=<random string>
ENC_KEY=<base64 of 32 random bytes>
COOKIE_SECURE=false
ALLOWED_ORIGIN_HOSTS=localhost,127.0.0.1
```

Generate the secrets:

```bash
python3 -c "import secrets;print(secrets.token_urlsafe(48))"                     # JWT_SECRET
python3 -c "import os,base64;print(base64.b64encode(os.urandom(32)).decode())"   # ENC_KEY
```

Start the server, then create an admin in a second terminal (venv active):

```bash
uvicorn app.main:app --reload --port 8000
```

```bash
ADMIN_USERNAME=admin ADMIN_PASSWORD='<your password>' python -m app.cli create-admin
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite dev server proxies `/api` to the backend on port 8000.

## Run with Docker (full stack, HTTPS)

**Requirements:** Docker with the Compose plugin.

```bash
cd deploy/docker
bash gen-cert.sh localhost 127.0.0.1      # creates certs/web.crt and certs/web.key
cp .env.example .env                      # then fill in the values
docker compose up -d --build
docker compose exec -e ADMIN_USERNAME=admin -e ADMIN_PASSWORD='<your password>' api python -m app.cli create-admin
```

Open `https://localhost/` and accept the self-signed certificate warning.

Stop the stack with `docker compose down`. Never use `docker compose down -v` unless you want to delete all data.

## Run on virtual machines

The VM deployment (web, api, and docker VMs on a host-only network) follows the steps in `deploy/vm/`. Replace `192.168.XX` in the config files with your subnet number.

## Security notes

- Secrets live only in `.env` files and `/etc/chat-api/api.env` on the server. They are never committed.
- Passwords are hashed. Session tokens are HttpOnly cookies.
- The database is not exposed. Only HTTPS on port 443 is published.
- Login is rate limited to 5 attempts per minute.

## Tests

```bash
tools/smoke_test.sh https://<host>
```

Checks status codes end to end.

## Folder layout

```
backend/        FastAPI app, models, WebSocket handler
frontend/       React and Vite app
deploy/vm/      VM configs: netplan, systemd, Nginx, UFW
deploy/docker/  Docker Compose stack and Nginx for the web container
tools/          smoke and load test scripts
docs/           firewall outputs and break-and-fix results
```