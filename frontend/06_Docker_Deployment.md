# 06. Docker Deployment (Part 5)

Project 01: Secure Full-Stack Real-Time Chat App. Data Communication and Computer Networks Lab, ITU.
Self-contained runbook for redeploying the same app with Docker on a third VM, inspecting the network, and comparing it with the VM deployment.

## 0. Shared constants

```
XX = last two digits of Partner A's roll number (XX+100 if needed)
VM3 = 192.168.XX.30   hostname <rollnoA>-docker   (static IP on the lab network + a NAT adapter for pulling images)
Client/admin 192.168.XX.1     API port 8000     DB PostgreSQL 5432
Compose service names: web, api, db        Network: lab-net (fixed name)
```
Every screenshot must show the hostname in the prompt. **Do not enable UFW on this VM** (published Docker ports bypass UFW).

## 1. Prepare the VM

Configure `<rollnoA>-docker` with netplan exactly like VM1/VM2 (static `192.168.XX.30/24` on the host-only adapter, DHCP on the NAT adapter; see `04_VM_Networking_Nginx_TLS.md` section 2). Install **Docker Engine** (not Docker Desktop, which hides the bridge and the iptables rules you must inspect):
```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER     # log out and in again
docker --version && docker compose version
```
(If the Docker apt repository is unreachable or changed, follow the current instructions at docs.docker.com for Ubuntu.)

## 2. Requirements from the PDF

1. **Frontend container:** Debian-based `nginx` image (for example `nginx:stable`) serving the built frontend and proxying `/api/` to the backend container, with a self-signed certificate for the Docker VM mounted as a volume, HTTPS on 443, **the same TLS settings and login rate limit as VM1**.
2. **Backend container:** built from its own Dockerfile and runs from the **image alone** (no source mounted from the host).
3. **Database container:** `postgres` with a **volume** so data survives a restart. Credentials, JWT secret and encryption key through environment variables or a `.env` file, never hard-coded.
4. **Networking:** a user-defined bridge network with the fixed name `lab-net`. Frontend reaches backend by service name; backend reaches the database by service name. Use `depends_on` so Nginx starts after the backend.
5. **Port exposure:** publish **only** the frontend (`443:443`). Backend and database ports are not published.
6. Everything defined in `docker-compose.yml`.

## 3. Repository layout

```
deploy/
  docker-compose.yml
  .env                  # real secrets, listed in .gitignore (commit only .env.example)
  .env.example
  certs/                # web.crt and web.key for <rollnoA>-docker (key never committed)
  web/
    Dockerfile
    default.conf
    dist/               # copy of the built frontend (npm run build)
  backend/              # backend source + Dockerfile (or build context ../backend)
```

## 4. Files

### 4.1 Backend `Dockerfile`
```dockerfile
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
RUN useradd -r -u 10001 appuser
USER appuser
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--proxy-headers", "--forwarded-allow-ips", "*", "--ws-max-size", "65536"]
```
`EXPOSE` only documents the port; nothing is published to the host. `--forwarded-allow-ips "*"` is acceptable here because only the web container can reach the backend on `lab-net`.

### 4.2 Web `Dockerfile`
```dockerfile
FROM nginx:stable
COPY default.conf /etc/nginx/conf.d/default.conf
COPY dist/ /usr/share/nginx/html/
```

### 4.3 `web/default.conf` (same as VM1, but the upstream is the service name)
Files in `/etc/nginx/conf.d/` are already inside the `http` context, so `limit_req_zone` can live here.
```nginx
limit_req_zone $binary_remote_addr zone=login:10m rate=5r/m;

server {
    listen 443 ssl;
    ssl_certificate     /etc/ssl/lab/web.crt;
    ssl_certificate_key /etc/ssl/lab/web.key;
    ssl_protocols TLSv1.2 TLSv1.3;

    root /usr/share/nginx/html;

    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;

    location / { try_files $uri /index.html; }

    location = /api/v1/auth/login {
        limit_req zone=login burst=3 nodelay;
        limit_req_status 429;
        proxy_pass http://api:8000;
    }

    location /api/v1/ws {
        proxy_pass http://api:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade    $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }

    location /api/ {
        proxy_pass http://api:8000;
    }
}
```
Only 443 is published, so there is no port-80 server here (state this in the report).

### 4.4 Certificate for the Docker VM
```bash
mkdir -p certs
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout certs/web.key -out certs/web.crt \
  -subj "/CN=<rollnoA>-docker" \
  -addext "subjectAltName=DNS:<rollnoA>-docker,IP:192.168.XX.30"
chmod 600 certs/web.key
```
Mounted read-only into the web container at `/etc/ssl/lab`.

### 4.5 `.env` (never commit; commit `.env.example` with placeholders)
```
POSTGRES_USER=chat_app
POSTGRES_PASSWORD=<DB_PASSWORD>
POSTGRES_DB=chatdb

DB_HOST=db
DB_PORT=5432
DB_NAME=chatdb
DB_USER=chat_app
DB_PASSWORD=<DB_PASSWORD>
JWT_SECRET=<JWT_SECRET>
ENC_KEY=<BASE64_32_BYTE_KEY>
API_BIND_IP=0.0.0.0
ALLOWED_ORIGIN_HOSTS=<rollnoA>-docker,192.168.XX.30,localhost
COOKIE_SECURE=true
```
The backend reads `DB_HOST` from the environment, so the same code uses `127.0.0.1` on VM2 and `db` here.

### 4.6 `docker-compose.yml`
```yaml
services:
  web:
    build: ./web
    ports:
      - "443:443"                 # the ONLY published port
    volumes:
      - ./certs:/etc/ssl/lab:ro
    depends_on:
      api:
        condition: service_healthy
    networks: [lab-net]

  api:
    build: ./backend
    env_file: .env
    depends_on:
      db:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/v1/health')"]
      interval: 5s
      timeout: 3s
      retries: 10
    networks: [lab-net]           # no ports published

  db:
    image: postgres:16
    env_file: .env
    volumes:
      - dbdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 10
    networks: [lab-net]           # no ports published

volumes:
  dbdata:

networks:
  lab-net:
    name: lab-net                 # fixed name so `docker network inspect lab-net` works
```
The service names `web`, `api` and `db` match the PDF's commands (`getent hosts api`, `getent hosts db`). Nginx resolves `api` when it starts, so `depends_on` with a health check prevents "host not found" at startup.

### 4.7 Run
```bash
cd deploy
docker compose up -d --build
docker compose ps
docker compose logs -f api
docker compose exec api python -m app.cli create-admin      # with ADMIN_USERNAME / ADMIN_PASSWORD set (-e)
curl -k https://localhost/api/v1/health                      # db_reachable must be true
```
Restart test (data must survive): `docker compose down` then `docker compose up -d` (do **not** use `-v`), and check that users and messages are still there.

## 5. Inspect the network (screenshots and an explanation of each)

```bash
docker network ls
docker network inspect lab-net            # subnet, gateway, container names and IPs
docker exec <web-container> getent hosts api
docker exec <web-container> getent hosts db
ip addr show                              # find the Docker bridge (br-xxxxxxxx for lab-net) and docker0
sudo iptables -t nat -L -n -v             # DOCKER chain: DNAT for 443; POSTROUTING MASQUERADE
```
What each shows:
- `docker network ls`: the networks Docker created; `lab-net` is a user-defined **bridge**.
- `docker network inspect lab-net`: the subnet and gateway Docker chose and the IP of each container.
- `getent hosts api` / `db`: Docker's embedded DNS (127.0.0.11 inside the container) resolving service names to the container IPs.
- `ip addr show`: the Linux bridge interface with the gateway address of the subnet, plus the veth ends of each container.
- `iptables -t nat`: the DNAT rule sending host port 443 to the web container's IP:443 and the masquerade rule for outbound traffic.

**Prove the backend and database are not reachable** (from the Docker VM and from another lab machine):
```bash
nc -vz 192.168.XX.30 8000          # must fail
nc -vz 192.168.XX.30 5432          # must fail
nmap -Pn -p 443,8000,5432 192.168.XX.30      # only 443 open
curl -k https://localhost/api/v1/health      # on the Docker VM: db_reachable true
```
Then **repeat from Part 1 against the Docker deployment:** login, the rate-limit loop (429s), 401 and 403 responses, and a working WebSocket chat (`101 Switching Protocols`).

## 6. Comparison table (one sentence per cell)

| Aspect | Two VMs (Parts 2 to 4) | Docker containers (Part 5) |
|---|---|---|
| IP assignment | Static IPs from netplan on the host-only network | Docker assigns container IPs from the `lab-net` subnet |
| Name resolution | `/etc/hosts` entry `api.lab.local` | Docker's embedded DNS resolves service names `api` and `db` |
| Isolation / firewalling | Separate machines, UFW rules per VM | Separate network namespaces; only published ports are reachable; Docker manages the iptables rules |
| How a port is exposed | A service binds an interface and UFW allows it | `ports:` publishes it via DNAT; everything else stays on `lab-net` |
| Start-up time and resources | Full OS per VM, slower boot, more RAM | Starts in seconds, shares the host kernel, much lighter |

## 7. Written answers

- **Why containers reach each other by name on a user-defined network but not on the default bridge:** Docker runs an embedded DNS server (127.0.0.11 inside the container) for user-defined networks that resolves container and service names; the default bridge has no such name resolution (only legacy links or IPs).
- **What NAT (port publishing) does to a packet arriving on host port 443:** a DNAT rule in the `DOCKER` chain of the nat table rewrites the destination address and port to the web container's IP:443, then the packet is forwarded over the bridge. Connection tracking rewrites the reply packets back to the host's address so the client sees a normal answer. (Outbound container traffic is masqueraded to the host's address.)

## 8. Checklist

- [ ] `docker-compose.yml`, both Dockerfiles, `default.conf`, `.env.example` (no secrets) in the ZIP
- [ ] Only `443:443` published; backend and database never published
- [ ] `lab-net` fixed name; `depends_on` with health checks; DB volume survives restart
- [ ] Cert for `<rollnoA>-docker` and `192.168.XX.30` in the SAN, mounted as a volume
- [ ] Inspection outputs and explanations; nc/nmap proof; health shows `db_reachable: true`
- [ ] Login, rate limit (429), 401/403 and WebSocket tests repeated on Docker
- [ ] Comparison table and the two written answers
- [ ] No UFW on this VM

## 9. Common traps

- Mounting source code into the backend container (must run from the image alone).
- Publishing `8000` or `5432` with `ports:`.
- Using `docker compose down -v`, which deletes the database volume.
- Docker Desktop instead of Docker Engine.
- `DB_HOST` left at `127.0.0.1` inside the container (it must be `db`).
- Forgetting the WebSocket location block in `default.conf`.
