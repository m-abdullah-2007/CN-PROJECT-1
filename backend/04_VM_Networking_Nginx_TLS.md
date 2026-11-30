# 04. VM Deployment, Networking, Nginx and TLS (Parts 2 and 3)

Project 01: Secure Full-Stack Real-Time Chat App. Data Communication and Computer Networks Lab, ITU.
Self-contained runbook for building VM1 (frontend + Nginx) and VM2 (backend + PostgreSQL), the addressing plan, name resolution, and HTTPS. Firewall is in `05_Firewall_UFW.md`. Application code is in `02_Backend_Spec.md` and `03_Frontend_Spec.md`.

## 0. Shared constants

```
XX = last two digits of Partner A's roll number (XX+100 if 00, or if 192.168.XX.0/24 overlaps your host network;
     check with `ip route` / `route print` / `netstat -rn`). If also taken, pick another unused 192.168.x.0/24 and state it.
Subnet 192.168.XX.0/24   Client/admin 192.168.XX.1
VM1 192.168.XX.10  <rollnoA>-web     VM2 192.168.XX.20  <rollnoA>-api     VM3 192.168.XX.30  <rollnoA>-docker
API port 8000   DB PostgreSQL 127.0.0.1:5432   Name used by Nginx: api.lab.local
```
**Every screenshot must show the hostname in the terminal prompt**, otherwise it is not marked.

## 1. Hypervisor network layout

- Create **one host-only network** with subnet `192.168.XX.0/24`, host adapter `192.168.XX.1`, and **turn off the hypervisor's DHCP server** for it. Your host is the Client and the admin IP.
- VirtualBox on Linux/macOS (6.1.28+) only accepts host-only ranges inside `192.168.56.0/21` unless you create `/etc/vbox/networks.conf` (and the folder) containing `* 192.168.0.0/16` **before** creating the network. Windows needs no change. VMware: set the subnet in the Virtual Network Editor and untick local DHCP.
- The hypervisor's NAT network must not use the lab subnet (VirtualBox NAT uses 10.0.2.0/24, fine; VMware picks automatically, check both).
- Each VM has **two adapters**: Adapter 1 NAT (DHCP, internet for installing packages, provides the default route); Adapter 2 host-only (lab network, static IP). Do **not** use a VirtualBox Internal Network for the lab adapter (the host could not reach the VMs).
- Ubuntu Server 22.04 or 24.04 LTS, no desktop. 1 to 2 vCPUs; 1 GB RAM for VM1; 2 GB for VM2 and the Docker VM.
- Windows host: use `curl.exe` (plain `curl` is a PowerShell alias), install nmap and Git for Windows (includes openssl), or run client commands from another VM. Hosts file: `C:\Windows\System32\drivers\etc\hosts`.

## 2. Hostnames and static IPs

```bash
sudo hostnamectl set-hostname <rollnoA>-web        # <rollnoA>-api on VM2, <rollnoA>-docker on VM3
ip -br link                                        # find interface names (here enp0s3 = NAT, enp0s8 = host-only)
```
Edit the netplan file the installer created (`/etc/netplan/00-installer-config.yaml` on 22.04 or `50-cloud-init.yaml` on 24.04) instead of adding a second file for the same interface, and replace any DHCP on the host-only adapter with the static address:
```yaml
network:
  version: 2
  ethernets:
    enp0s3:                          # NAT adapter: internet, default route via DHCP
      dhcp4: true
    enp0s8:                          # host-only adapter: lab network, static, no gateway
      dhcp4: false
      addresses: [192.168.XX.10/24]  # .20 on VM2, .30 on the Docker VM
```
```bash
sudo chmod 600 /etc/netplan/*.yaml
sudo netplan try          # press Enter to accept
ip -br addr ; ip route
```
If cloud-init rewrites the file at reboot: create `/etc/cloud/cloud.cfg.d/99-disable-network-config.cfg` containing `network: {config: disabled}`.

The lab adapter deliberately has **no gateway**: traffic for 192.168.XX.0/24 goes out directly on the lab adapter and everything else uses the default route DHCP installs on the NAT adapter.

### 2.1 Addressing plan table (fill in for the report)

| Hostname | IP / mask | Gateway | MAC address | Role |
|---|---|---|---|---|
| `<rollnoA>-web` | 192.168.XX.10/24 | none (on-link) | ... | VM1: Nginx + frontend |
| `<rollnoA>-api` | 192.168.XX.20/24 | none (on-link) | ... | VM2: backend + database |

Also record the default route `ip route` shows (via the NAT adapter).

### 2.2 Evidence and answers
Show `ip addr`, `ip route`, `ip neigh` (ping first so it is not empty), and `ping` in both directions, with hostnames visible.
- Network address `192.168.XX.0`, broadcast `192.168.XX.255`, **254** usable hosts.
- Direct vs gateway: the sender applies the mask to the destination. Same network means it is on-link, so ARP for the destination's MAC and send directly; otherwise send to the default gateway.

## 3. Name resolution

On VM1:
```bash
echo '192.168.XX.20  api.lab.local' | sudo tee -a /etc/hosts
getent hosts api.lab.local
```
Nginx must proxy using `api.lab.local`, not the IP.

Answer: Linux resolves names in the order of the `hosts:` line in `/etc/nsswitch.conf` (normally `files` first, then `dns`), so `/etc/hosts` wins. With a DNS server you would add an A record for `api.lab.local` and point the resolver (`/etc/resolv.conf` or systemd-resolved) at it. Note that Nginx resolves a plain hostname in `proxy_pass` once at start/reload, so a changed address needs a reload.

## 4. VM2: database

```bash
sudo apt update && sudo apt install -y postgresql
sudo -u postgres psql <<'SQL'
CREATE USER chat_app WITH PASSWORD '<DB_PASSWORD>';
CREATE DATABASE chatdb OWNER chat_app;
SQL
```
Edit `/etc/postgresql/<ver>/main/postgresql.conf`: `listen_addresses = 'localhost'`. Edit `pg_hba.conf` so the app user connects only over loopback with scram:
```
host    chatdb    chat_app    127.0.0.1/32    scram-sha-256
```
`sudo systemctl restart postgresql`, then test: `psql -h 127.0.0.1 -U chat_app -d chatdb -c '\conninfo'`. The backend connects to `127.0.0.1` over TCP (the name `localhost` can use a Unix socket instead).

## 5. VM2: backend as a service

```bash
sudo apt install -y python3-venv
sudo useradd -r -s /usr/sbin/nologin chatapi
sudo mkdir -p /opt/chat-api && sudo chown $USER /opt/chat-api
# copy the backend there (git clone or scp), then:
python3 -m venv /opt/chat-api/venv && /opt/chat-api/venv/bin/pip install -r /opt/chat-api/requirements.txt
sudo install -d -m 750 /etc/chat-api
sudo nano /etc/chat-api/api.env && sudo chmod 600 /etc/chat-api/api.env      # real values, never committed
```
`/etc/chat-api/api.env`:
```
DB_HOST=127.0.0.1
DB_PORT=5432
DB_NAME=chatdb
DB_USER=chat_app
DB_PASSWORD=<DB_PASSWORD>
JWT_SECRET=<JWT_SECRET>
ENC_KEY=<BASE64_32_BYTE_KEY>
API_BIND_IP=192.168.XX.20
ALLOWED_ORIGIN_HOSTS=<rollnoA>-web,192.168.XX.10
COOKIE_SECURE=true
```
`/etc/systemd/system/chat-api.service`:
```ini
[Unit]
Description=Chat API
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=chatapi
WorkingDirectory=/opt/chat-api
EnvironmentFile=/etc/chat-api/api.env
ExecStart=/opt/chat-api/venv/bin/uvicorn app.main:app --host 192.168.XX.20 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips=192.168.XX.10 --ws-max-size 65536
Restart=always

[Install]
WantedBy=multi-user.target
```
```bash
sudo systemctl daemon-reload && sudo systemctl enable --now chat-api
systemctl status chat-api ; journalctl -u chat-api -f
```
`After=network-online.target` matters: binding to a specific IP fails if the interface is not up yet. Create the first admin: run `python -m app.cli create-admin` with `ADMIN_USERNAME` and `ADMIN_PASSWORD` set in the environment.

## 6. VM1: Nginx and the frontend

```bash
sudo apt update && sudo apt install -y nginx
sudo mkdir -p /var/www/app && sudo chown $USER /var/www/app     # then scp the build here (see 03_Frontend_Spec.md)
sudo rm /etc/nginx/sites-enabled/default                         # otherwise the stock page answers on port 80
sudo nano /etc/nginx/sites-available/lab
sudo ln -s /etc/nginx/sites-available/lab /etc/nginx/sites-enabled/lab
sudo nginx -t && sudo systemctl reload nginx
```
Config (`/etc/nginx/sites-available/lab`). It is the PDF's sketch plus the WebSocket block. A location that sets its own `proxy_set_header` does **not** inherit the server-level ones, so the WebSocket block repeats them. The `limit_req_zone` line is in the `http` context (a `sites-enabled` file is already inside it). Nginx answers rate-limited requests with 503 unless `limit_req_status 429;` is set.
```nginx
limit_req_zone $binary_remote_addr zone=login:10m rate=5r/m;

server {
    listen 80 default_server;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    ssl_certificate     /etc/ssl/lab/web.crt;
    ssl_certificate_key /etc/ssl/lab/web.key;
    ssl_protocols TLSv1.2 TLSv1.3;

    root /var/www/app;

    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;

    location / { try_files $uri /index.html; }

    location = /api/v1/auth/login {
        limit_req zone=login burst=3 nodelay;
        limit_req_status 429;
        proxy_pass http://api.lab.local:8000;
    }

    location /api/v1/ws {
        proxy_pass http://api.lab.local:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade    $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;          # longer than the 25 s heartbeat
    }

    location /api/ {
        proxy_pass http://api.lab.local:8000;
    }
}
```
State in the report: port 80 **redirects with 301** because a user typing `http://` still ends up encrypted and nothing is served in cleartext.

## 7. Verify the listening sockets

`sudo ss -tulnp` on both VMs (screenshots). Expected:

| Machine | Socket | Process |
|---|---|---|
| VM1 | `0.0.0.0:443`, `0.0.0.0:80`, `:22` | nginx, sshd |
| VM2 | `192.168.XX.20:8000` | uvicorn |
| VM2 | `127.0.0.1:5432` | postgres |

Answer: a service on `127.0.0.1` is reachable only from the same machine; on `0.0.0.0` it is reachable on every interface (including the NAT adapter); on a specific IP only through that address. **Backend:** the specific lab IP, so VM1 can reach it and the NAT side cannot. **Database:** `127.0.0.1`, because only the backend on the same machine needs it.

## 8. HTTPS and TLS (Part 3)

Create the self-signed certificate on VM1. CN and SAN must contain the VM1 hostname, and the SAN must also contain VM1's IP (Let's Encrypt cannot be used on a private network).
```bash
sudo mkdir -p /etc/ssl/lab
sudo openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /etc/ssl/lab/web.key -out /etc/ssl/lab/web.crt \
  -subj "/CN=<rollnoA>-web" \
  -addext "subjectAltName=DNS:<rollnoA>-web,IP:192.168.XX.10"
sudo chmod 600 /etc/ssl/lab/web.key
openssl x509 -in /etc/ssl/lab/web.crt -noout -subject -issuer -dates -ext subjectAltName
```
The app must be reachable **only over HTTPS**; allow only TLS 1.2 and 1.3.

### 8.1 Verification
```bash
curl -vk https://192.168.XX.10/api/v1/health
openssl s_client -connect 192.168.XX.10:443
curl -v --cacert web.crt https://<rollnoA>-web/api/v1/health      # no -k: hostname is checked
curl -vk --tls-max 1.1 https://192.168.XX.10/                     # must fail (old TLS refused)
curl -vkI http://192.168.XX.10/                                   # 301 to https
```
For the `--cacert` command copy `web.crt` to the client and add `192.168.XX.10 <rollnoA>-web` to the client's hosts file. Also show `101 Switching Protocols` for the WebSocket in browser dev tools (Network tab) and in `/var/log/nginx/access.log`.

### 8.2 Written answers
- **Negotiated version and cipher suite:** read them from `openssl s_client` or `curl -v`. **Subject, issuer, validity:** from the `openssl x509` command (issuer equals subject because it is self-signed).
- **Why the browser warns:** the certificate is signed by its own key, not by a CA the browser trusts, so no chain of trust can be built. A CA adds an independent third party vouching that the key belongs to that name, with a chain up to a root already in the trust store.
- **Plain HTTP between VM1 and VM2:** an attacker on that network can read and modify requests and responses, including the Cookie header (the JWT) and message text. The `Secure` flag still works because it controls what the browser sends, and the browser only talks to Nginx over HTTPS. Protect the hop with TLS to the backend (`proxy_pass https://...` with certificate verification, the PDF's bonus) or a VPN/WireGuard tunnel.

## 9. Evidence to capture in these parts

- [ ] `ip addr`, `ip route`, `ip neigh`, ping both ways (hostname visible)
- [ ] `getent hosts api.lab.local` and the Nginx config
- [ ] `ss -tulnp` on both VMs
- [ ] `curl -v` showing 200, 201, 400, 401, 403, 404 and the cookie flags; Nginx and backend log lines
- [ ] Rate-limit loop with 429s and the Nginx log lines:
  `for i in $(seq 1 20); do curl -sk -o /dev/null -w "%{http_code}\n" -X POST https://192.168.XX.10/api/v1/auth/login; done` (with `rate=5r/m burst=3 nodelay`, about the first four requests pass, then 429)
- [ ] TLS outputs from section 8.1 and the certificate details
- [ ] `ss -tn` on VM2 showing long-lived ESTABLISHED WebSocket connections vs short REST connections

## 10. Common traps

- Missing WebSocket `location` block or `Upgrade`/`Connection` headers: the chat page loads but the socket fails.
- `proxy_read_timeout` below the heartbeat interval.
- Stock Nginx site left enabled.
- Backend starting before the lab interface is up (use `network-online.target`).
- Forgetting to copy `web.crt` to the client for the no-`-k` test.
- Secure cookie not issued behind the proxy: make sure the code sets `secure=True` and Uvicorn runs with `--proxy-headers`.
