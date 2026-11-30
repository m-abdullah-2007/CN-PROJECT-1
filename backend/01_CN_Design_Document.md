# 01. Computer Networks Design Document

Project 01: Secure Full-Stack Real-Time Chat App (Discord-like)
Data Communication and Computer Networks Lab, ITU

**Purpose of this document:** describe the network we are building and why, so that every address, port, connection, timeout and firewall rule has a reason we can explain in the viva. It covers only the networking and network-security side. The application design (routes, schema, UI) is in a separate document.

`XX` = last two digits of Partner A's roll number (use XX+100 if it is 00 or overlaps your host's real network). `<rollnoA>` = Partner A's roll number.

---

## 1. What we are building (network view)

Three machines on one private lab network, running a three-tier chat application, deployed twice:

1. **VM deployment (Parts 2 to 4):** VM1 runs Nginx and the React build, VM2 runs the FastAPI backend and PostgreSQL.
2. **Docker deployment (Part 5):** the same app as three containers on a Docker VM.

What makes the network side interesting for a chat app is that it uses **two traffic patterns at once**:

| Pattern | Used for | TCP behaviour |
|---|---|---|
| Short request/response (HTTP REST) | login, history, channels, admin actions | connection opened, used briefly, closed |
| Long-lived bidirectional (WebSocket) | live messages, presence, typing, receipts | one connection stays open for the whole session, carries many frames |

Both are visible with `ss`, `tcpdump` and the Nginx logs, which gives us strong evidence for the report.

---

## 2. Topology

```
                         Private lab network 192.168.XX.0/24 (host-only, no DHCP)

 Client (host / browser / curl)
 192.168.XX.1  (also the admin IP)
        |
        |  HTTPS / WSS  TCP 443
        v
 +----------------------------------+        HTTP / WS  TCP 8000         +----------------------------------+
 | VM1  <rollnoA>-web               |  -------------------------------->  | VM2  <rollnoA>-api               |
 | 192.168.XX.10/24                 |   name: api.lab.local (/etc/hosts)  | 192.168.XX.20/24                 |
 | Nginx: TLS, static files,        |                                     | FastAPI + Uvicorn (1 worker)     |
 | reverse proxy, login rate limit, |                                     |   listens on 192.168.XX.20:8000  |
 | WebSocket upgrade                |                                     |          |                       |
 +----------------------------------+                                     |          | TCP 127.0.0.1:5432    |
                                                                          |          v                       |
                                                                          | PostgreSQL (127.0.0.1 only)      |
                                                                          +----------------------------------+

 VM3  <rollnoA>-docker  192.168.XX.30/24   (Part 5: web, api, db containers on bridge network lab-net;
                                            only 443 published; also used as the third machine for nmap)

 Every VM also has a NAT adapter (DHCP) used only to install packages; it carries the default route.
```

**Traffic rules the design enforces**
- The client only ever talks to VM1.
- Only VM1 talks to VM2 (on the API port).
- Only the backend talks to the database, over loopback.

---

## 3. Addressing plan

| Hostname | Lab adapter (host-only) | Gateway on lab adapter | NAT adapter | Role |
|---|---|---|---|---|
| `<rollnoA>-web` | 192.168.XX.10/24 static | none (on-link) | DHCP, default route | VM1 |
| `<rollnoA>-api` | 192.168.XX.20/24 static | none (on-link) | DHCP, default route | VM2 |
| `<rollnoA>-docker` | 192.168.XX.30/24 static | none (on-link) | DHCP, default route | VM3 |
| Host (Client) | 192.168.XX.1 | n/a | n/a | test client, admin IP |

**Subnet facts (the PDF asks for these):**
- Mask `/24` = 255.255.255.0
- Network address `192.168.XX.0`
- Broadcast address `192.168.XX.255`
- Usable hosts: 254 (`.1` to `.254`); we use `.1`, `.10`, `.20`, `.30`

**Why the lab adapter has no gateway:** the lab network is a closed, isolated network. Traffic for 192.168.XX.0/24 is on-link and goes out the lab adapter; everything else uses the default route installed by DHCP on the NAT adapter. A gateway on the lab adapter would create two competing default routes.

**Routing decision on VM1 when sending to VM2:**
1. Compare destination `192.168.XX.20` with each route using the mask.
2. It matches the connected route `192.168.XX.0/24 dev <lab-iface>`, so the destination is on-link: **send directly** (ARP for VM2's MAC, then frame to that MAC).
3. A destination outside the subnet (for example a package mirror) matches only the default route, so it goes to the NAT gateway instead.

Evidence: `ip addr`, `ip route`, `ip neigh` (ping first), `ping` both ways.

---

## 4. Name resolution design

- VM1 has `/etc/hosts`: `192.168.XX.20  api.lab.local`.
- Nginx uses `proxy_pass http://api.lab.local:8000;` (the name, never the IP).
- Lookup order is defined by the `hosts:` line of `/etc/nsswitch.conf` (normally `files` before `dns`), so the hosts file wins and no DNS server is needed.
- **If a DNS server were used instead:** add an A record `api.lab.local -> 192.168.XX.20`, point the VMs' resolver at it. Nginx resolves a plain hostname in `proxy_pass` once at start/reload, so a changed address would need an Nginx reload (or a `resolver` directive with a variable).
- Client side: to verify the certificate by name, the client adds `192.168.XX.10  <rollnoA>-web` to its own hosts file.
- Docker side: service names `api` and `db` are resolved by Docker's embedded DNS (see section 10).

---

## 5. Ports and connections map

### 5.1 Listening sockets (expected `ss -tulnp`)

| Machine | Socket | Process | Why this bind address |
|---|---|---|---|
| VM1 | `0.0.0.0:443` | nginx | public entry point |
| VM1 | `0.0.0.0:80` | nginx | redirect to HTTPS |
| VM1 | `:22` | sshd | admin |
| VM2 | `192.168.XX.20:8000` | uvicorn | reachable from VM1 over the lab network, **not** on the NAT interface |
| VM2 | `127.0.0.1:5432` | postgres | only the local backend needs it |
| VM2 | `:22` | sshd | admin |

**Bind address meaning:** `127.0.0.1` = this machine only; `0.0.0.0` = every interface; a specific IP = only that interface/address. This is the first layer of access control for the backend and database.

### 5.2 Connections

| Connection | Transport | Lifetime | What it carries |
|---|---|---|---|
| Browser to VM1:443 | TCP + TLS 1.2/1.3 | short for REST; long for WSS | all client traffic (encrypted) |
| VM1 to VM2:8000 | TCP, plain HTTP/WS | one per proxied REST request; one long-lived per WebSocket | proxied API traffic (cleartext, see section 8) |
| VM2 backend to 127.0.0.1:5432 | TCP | pooled | SQL |

Nginx opens a new upstream connection per proxied REST request by default (HTTP/1.0 to the upstream, no keep-alive), so on VM2 REST appears as short-lived connections (briefly `TIME_WAIT`), while every open WebSocket appears as an `ESTABLISHED` connection that stays. This contrast is a good `ss -tn` screenshot.

---

## 6. Traffic flows

### 6.1 A REST request (for example login)
1. Client resolves/uses VM1's address; ARP (same subnet) gives VM1's MAC.
2. **TCP 3-way handshake** client to VM1:443.
3. **TLS handshake** (certificate sent, version and cipher negotiated, session keys derived).
4. Encrypted HTTP request `POST /api/v1/auth/login`.
5. Nginx checks the login rate limit (`limit_req`), then opens a TCP connection to `api.lab.local:8000` (VM2) and forwards the request as plain HTTP, adding `Host`, `X-Real-IP`, `X-Forwarded-Proto`.
6. The backend talks to PostgreSQL over loopback, signs the JWT, and replies with `Set-Cookie` (Secure, HttpOnly, SameSite).
7. Nginx returns the response to the client over the TLS connection.

### 6.2 A WebSocket session (the chat itself)
1. Same TCP and TLS setup as above (to port 443).
2. Browser sends `GET /api/v1/ws` with `Upgrade: websocket` and `Connection: Upgrade`; the cookie and `Origin` header are included automatically.
3. Nginx matches the dedicated WebSocket location, forwards the upgrade headers (HTTP/1.1) to VM2.
4. Backend validates the cookie (JWT), the ban status and the `Origin`, then answers **`101 Switching Protocols`**.
5. The same TCP connection now carries **WebSocket frames in both directions**: `message.send`, `message.new`, `typing`, `presence`, `receipt`, heartbeats. Client frames are masked; the whole path (browser to Nginx) is inside TLS (`wss://`).
6. Closing: a clean close sends a close frame (and TCP FIN); an application close uses a code (`4401` token expired, `4403` banned).

### 6.3 A chat message end to end
Sender client -> (WSS, 443) -> Nginx -> (WS, 8000) -> backend -> database (stored first, encrypted body) -> backend pushes `message.new` to every connected member's socket, `message.ack` to the sender -> recipient sends `read` -> backend pushes `receipt`. Offline recipients get the message when they reconnect and send `sync`.

---

## 7. WebSocket and TCP behaviour design (the "real-time" part)

### 7.1 Timeouts must be consistent

| Timer | Value | Where | Why |
|---|---|---|---|
| Client heartbeat (`ping`) | every 25 s | frontend | keeps the connection active and measures liveness |
| Server drops silent connection | after about 75 s (3 missed heartbeats) | backend | detects dead peers and marks the user offline |
| `proxy_read_timeout` on the WS location | 120 s | Nginx | Nginx closes a proxied connection that is silent for this long, so it must be **longer** than the heartbeat interval (the default of 60 s would also survive a 25 s heartbeat, but 120 s leaves margin) |
| JWT expiry | about 30 min | backend | server closes the socket with `4401` when the token expires |
| Reconnect backoff | 1 s growing to 30 s, with jitter | frontend | avoids a reconnect storm after an outage |

Rules: the heartbeat interval (25 s) must be shorter than the Nginx read timeout (120 s), otherwise Nginx would cut healthy idle connections; the server drop timeout (75 s) allows about three missed heartbeats before declaring a client dead. Browsers cannot send protocol-level WebSocket ping frames, so the heartbeat is an application-level JSON `ping`/`pong`.

### 7.2 How each disconnect is detected

| Situation | What happens on the wire | How it is detected |
|---|---|---|
| User closes the tab | close frame / TCP FIN | immediate; presence goes offline |
| Client loses network (no FIN) | silence | server heartbeat timeout (about 75 s); client side `onclose` or missed `pong` |
| Backend stopped or restarted | TCP FIN/RST from VM2 | Nginx closes the client side; client sees close, starts backoff reconnect |
| Firewall blocks the API port mid-session | packets dropped | heartbeats stop; timeouts on both sides; reconnect attempts fail until the rule is removed |
| Token expires | server sends close `4401` | client re-authenticates, reconnects |
| User banned by an admin | server sends close `4403` | client stops reconnecting and shows a message |

### 7.3 Ordering, duplicates and catch-up
- Each conversation has a server-assigned sequence number (`seq`), so ordering is defined by the server, not by client clocks.
- Each message carries a client-generated id so a resend after reconnect is not stored twice.
- On reconnect the client sends the last `seq` it saw per conversation; the server replays the gap from the database.

### 7.4 Concurrency
One Uvicorn worker holds all connection state in memory (who is online, which socket belongs to whom). That is why we run **one worker**. With several workers a message would reach only the sockets in the same process; a message broker (Redis pub/sub) would be the scaling path. State this in the report as a deliberate choice.

---

## 8. TLS design (client to VM1)

| Item | Decision |
|---|---|
| Certificate | self-signed (openssl), RSA 2048, 365 days |
| Subject / CN | `<rollnoA>-web` |
| SAN | `DNS:<rollnoA>-web` and `IP:192.168.XX.10` |
| Protocols | `ssl_protocols TLSv1.2 TLSv1.3;` only |
| Port 80 | **301 redirect** to HTTPS (a user typing `http://` still ends up on HTTPS; nothing is served in cleartext) |
| Private key | `/etc/ssl/lab/web.key`, mode 600 |
| Cookie `Secure` flag | works because the browser only talks to Nginx over HTTPS |

**Why the browser warns:** the certificate is signed by its own key, not by a Certificate Authority the browser trusts, so the chain of trust cannot be built. A CA adds a trusted third party that vouches for the name/key binding, with a chain up to a root already in the trust store.

**The cleartext hop (VM1 to VM2):** inside the private network traffic is plain HTTP/WS. An attacker on that network could read and modify requests and responses, including the Cookie header (the JWT) and message plaintext. The `Secure` flag still works because it only controls what the *browser* sends, and the browser never uses that hop. Protection options: TLS to the backend with certificate verification (`proxy_pass https://...`, the PDF's bonus), or a VPN/WireGuard tunnel between the VMs. We document the risk and, if time allows, implement the bonus.

Evidence: `curl -vk`, `openssl s_client`, `curl --cacert web.crt` (no `-k`, hostname checked), negotiated version and cipher, certificate subject/issuer/validity, and `101 Switching Protocols` over `wss://`.

---

## 9. Firewall design (UFW on VM1 and VM2)

**Principles:** default deny incoming, allow outgoing, least privilege, stateful rules.

| Machine | Port | Allowed source | Purpose |
|---|---|---|---|
| VM1 | 443/tcp | anywhere | HTTPS and WSS |
| VM1 | 80/tcp | anywhere | redirect |
| VM1 | 22/tcp | `192.168.XX.1` only | SSH |
| VM2 | 8000/tcp | `192.168.XX.10` only | API from Nginx |
| VM2 | 22/tcp | `192.168.XX.1` only | SSH |
| VM2 | 5432/tcp | nobody (no rule) | DB is local only |

**Defence in depth for the database:** two independent layers protect PostgreSQL: it listens only on `127.0.0.1` (nothing to connect to from the network) and the firewall has no rule for 5432. If one is misconfigured, the other still protects it. This shows least privilege and layered security.

**Key facts to be able to explain**
- UFW is stateful: replies to allowed connections are accepted via connection tracking, so no rule is needed for reply packets.
- Rule order matters: first matching rule wins, so a deny placed before an allow hides the allow.
- `deny` silently drops (scan shows *filtered*, connections time out); `reject` answers with an error (scan shows *closed*, fails immediately).
- DB port before UFW is **closed** (host answers RST because nothing listens on that interface); after UFW it is **filtered** (packet dropped before reaching any socket).
- 401/403 (application-layer block) vs firewall block: the first completes TCP and returns an HTTP response with a status code at once; a DROP gives a timeout, a REJECT gives "connection refused".
- UFW is **not** used on the Docker VM, because published Docker ports bypass UFW through Docker's own iptables rules.
- Enable the SSH rule before `ufw enable`, and keep the SSH session open while testing.

Evidence: `ufw status verbose` and `numbered` on both VMs; `nmap -Pn -p 22,80,443,8000,5432 <ip>` from a third machine before and after; the filled test table (HTTPS allowed, direct API from client blocked, VM1 to API allowed, DB unreachable from client and VM1, DB reachable from the backend over localhost, arbitrary port 8080 blocked).

---

## 10. Docker network design (Part 5)

```
 Docker VM 192.168.XX.30
 host port 443  ---- DNAT (iptables nat, DOCKER chain) ---->  web container :443
                                                                   |
                                  user-defined bridge  lab-net     |  http://api:8000
                                  (subnet and IPs assigned by Docker)
                                                                   v
                                                              api container :8000
                                                                   |  db:5432
                                                                   v
                                                              db container :5432 (volume dbdata)
```

- **Network:** user-defined bridge, fixed name `lab-net` (so `docker network inspect lab-net` works).
- **Service names:** `web`, `api`, `db`. Nginx proxies to `http://api:8000`; the backend connects to `db:5432`.
- **Name resolution:** Docker's embedded DNS (127.0.0.11 inside the container) resolves service names on user-defined networks; the default bridge has no such name resolution.
- **Port exposure:** only `443:443` is published. `api` and `db` ports are never published, so they are unreachable from the host and from other lab machines.
- **NAT:** a packet arriving at host port 443 is rewritten by a **DNAT** rule in the `DOCKER` chain (nat table) to the web container's IP:443; conntrack rewrites replies back. Outbound container traffic is masqueraded.
- **TLS and rate limit:** same TLS settings and login rate limit as VM1; certificate for `<rollnoA>-docker` and `192.168.XX.30` in the SAN, mounted as a volume.
- **Startup order:** `depends_on` (with health checks) so Nginx starts after the backend, and the backend after the database.

**Comparison to prepare**

| Aspect | Two VMs | Docker containers |
|---|---|---|
| IP assignment | static netplan on host-only network | Docker assigns from the `lab-net` subnet |
| Name resolution | `/etc/hosts` (`api.lab.local`) | embedded DNS (`api`, `db`) |
| Isolation / firewalling | separate machines, UFW per VM | network namespaces, only published ports reachable, Docker-managed iptables |
| Exposing a port | service binds an interface + UFW allows it | `ports:` publishes via DNAT; everything else stays internal |
| Start-up and resources | full OS per VM, slower, more RAM | seconds, shared kernel, light |

Evidence: `docker network ls`, `docker network inspect lab-net`, `docker exec <web> getent hosts api` and `db`, `ip addr show` (the bridge), `sudo iptables -t nat -L -n -v`, `nc -vz` / `nmap` proving 8000 and 5432 are unreachable, `curl -k https://localhost/api/v1/health` showing the database reachable.

---

## 11. Security zones and trust boundaries

| Zone | Machines | Trust | Protection |
|---|---|---|---|
| Untrusted client | browser, curl, host | none | TLS to VM1, JWT cookie, rate limit, backend validation |
| Edge | VM1 (Nginx) | exposed | UFW (443, 80 open; SSH from admin IP), TLS only 1.2/1.3 |
| Internal | VM2 backend | trusted but cleartext link | UFW allows only VM1 on 8000; bound to lab IP |
| Data | PostgreSQL on VM2 | most protected | loopback only, no firewall rule, dedicated DB user, scram-sha-256 |

Network-level security rests on three ideas: **least privilege** (only the ports and sources required), **defence in depth** (bind address plus firewall, TLS plus cookie flags), and **separation of tiers** (only the next tier can talk to the one behind it).

---

## 12. Design decisions log

| Decision | Choice | Reason |
|---|---|---|
| Lab adapter gateway | none (on-link) | closed network; avoids two default routes |
| Backend bind | `192.168.XX.20:8000` | reachable by VM1 only through the lab network, not on NAT |
| DB bind | `127.0.0.1:5432` | only the local backend needs it |
| Port 80 | 301 redirect | keeps `http://` links working, nothing served in cleartext |
| TLS versions | 1.2 and 1.3 | modern, required by the PDF |
| Upstream name | `api.lab.local` via `/etc/hosts` | required by the PDF; shows name resolution |
| Worker count | 1 | presence/connection state is in memory |
| Heartbeat | 25 s ping, 75 s drop, 120 s Nginx read timeout | detects dead peers and survives Nginx idle timeout |
| Cookie SameSite | Strict | everything is same-origin |
| Docker VM firewall | none (no UFW) | Docker's published ports bypass UFW |
| VM1 to VM2 hop | cleartext (documented); TLS as bonus | scope and time; risk explained in the report |

---

## 13. Verification plan: claim to proof

| Design claim | Proof |
|---|---|
| Addressing is correct | `ip -br addr`, `ip route`, `ip neigh`, ping both ways |
| Backend reachable only on the lab IP | `ss -tulnp` on VM2 |
| DB local only | `ss -tulnp` (127.0.0.1:5432), nmap shows 5432 filtered |
| Nginx proxies by name | `getent hosts api.lab.local`, Nginx config, request reaches VM2 |
| TLS version/cipher/cert | `openssl s_client`, `curl -v`, `openssl x509 -noout ...` |
| Old protocols refused | `curl -vk --tls-max 1.1 https://192.168.XX.10/` fails with a handshake/protocol error (or `nmap --script ssl-enum-ciphers -p 443 <ip>` lists only TLS 1.2 and 1.3) |
| WebSocket works through the proxy | `101 Switching Protocols` in browser dev tools and Nginx log |
| Persistent vs short connections | `ss -tn` on VM2 (ESTABLISHED WS vs TIME_WAIT REST), `tcpdump` frames |
| Heartbeats and reconnect | stop backend or block port mid-session, show detection, reconnect, replay |
| Firewall enforces least privilege | UFW status, nmap before/after, test table |
| Rate limit | curl loop with 429s and Nginx log lines |
| Docker isolation | `nc -vz` to 8000 and 5432 fails, `curl -k https://localhost/api/v1/health` works |

---

## 14. Troubleshooting map (for Part 6)

Work layer by layer and stop at the first failing layer:

| Layer | Question | Tools |
|---|---|---|
| Link / IP | Can the machines reach each other? Right mask and route? | `ip -br addr`, `ip route`, `ip neigh`, `ping` |
| Name | Does `api.lab.local` resolve to the right IP? | `getent hosts api.lab.local`, `/etc/hosts` |
| Transport | Is the port listening, and is it reachable? | `sudo ss -tulnp`, `nc -vz <ip> <port>`, `nmap -Pn -p ...`, `sudo ufw status numbered` |
| TLS | Is the certificate valid for the name used? | `curl -v` without `-k`, `openssl s_client` |
| Application | Does the API answer, and what does it say? | `curl -v`, `/api/v1/health`, Nginx and backend logs, `systemctl status` |

| Symptom | Most likely layer |
|---|---|
| 502 Bad Gateway from Nginx | backend stopped, wrong `proxy_pass` port, or backend bound to 127.0.0.1 |
| Request hangs then 504 / timeout | firewall DROP (wrong source IP, deny before allow) |
| "Connection refused" immediately | nothing listening, or a REJECT |
| Works with `-k`, fails without | certificate CN/SAN mismatch |
| 401 for everyone | JWT secret changed or cookie not sent |
| 429 right away | login rate limit too strict |
| `db_reachable: false` | wrong DB user host or password |
| VMs cannot see each other | wrong subnet mask or wrong adapter config |

---

## 15. Open items to settle with your partner

- [ ] Partner A (lower roll number) and the resulting `XX`; check it does not overlap your host network, otherwise use XX+100.
- [ ] Final API port (this document assumes 8000).
- [ ] Hypervisor (VirtualBox or VMware) and the interface names (`ip -br link`).
- [ ] Whether to attempt the TLS bonus on the VM1 to VM2 hop.
- [ ] Which machine is the third machine for nmap (the Docker VM is recommended).
