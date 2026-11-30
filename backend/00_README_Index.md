# 00. Project 01 Document Index

Secure Full-Stack Real-Time Chat App (Discord-like): Data Communication and Computer Networks Lab, ITU.
Each file below can be used on its own. Every file repeats the shared constants it needs, so you can hand any one of them to your partner.

## Files

| File | Use it for | PDF part |
|---|---|---|
| `Project01_Implementation_Plan.md` | The single combined plan (everything in one place) | all |
| `01_CN_Design_Document.md` | What network we are building and why (topology, addressing, ports, flows, timeouts, TLS, firewall, Docker network, verification plan) | 2 to 5 (design view) |
| `02_Backend_Spec.md` | FastAPI backend: schema, routes, auth, AES-GCM, WebSocket layer, code skeletons, curl tests | 1 |
| `03_Frontend_Spec.md` | React frontend: pages, API client, WebSocket manager with reconnect, build and deploy | 1 |
| `04_VM_Networking_Nginx_TLS.md` | Hypervisor network, static IPs, `/etc/hosts`, PostgreSQL, systemd service, Nginx, TLS, verification | 2 and 3 |
| `05_Firewall_UFW.md` | UFW rules, nmap before/after, test table, written answers | 4 |
| `06_Docker_Deployment.md` | Dockerfiles, compose file, network inspection, VM vs container comparison | 5 |
| `07_Break_and_Fix.md` | The seven allowed faults, how to inject/diagnose/fix, tables | 6 |
| `08_Report_and_Submission.md` | Report outline, all written answers, evidence checklist, ZIP/Git/contribution, viva prep | submission |

## Shared constants (the same in every file)

```
XX            = last two digits of Partner A's roll number (Partner A = lower roll number); use XX+100 if it is 00 or overlaps your host network
Subnet        = 192.168.XX.0/24      Client/admin = 192.168.XX.1
VM1 (web)     = 192.168.XX.10        <rollnoA>-web
VM2 (api+db)  = 192.168.XX.20        <rollnoA>-api
VM3 (docker)  = 192.168.XX.30        <rollnoA>-docker
API port 8000 | PostgreSQL 127.0.0.1:5432 | API base path /api/v1 | Nginx upstream name api.lab.local
```

## Interfaces between the documents (so each can be built independently)

- **Backend and frontend** agree on the JSON envelope `{ok, data, error}`, the REST route table, and the WebSocket event list (both files contain the same contract).
- **Backend and deployment** agree on the environment variable names (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`, `ENC_KEY`, `API_BIND_IP`, `ALLOWED_ORIGIN_HOSTS`, `COOKIE_SECURE`) and the API port 8000.
- **Frontend and Nginx** agree that the app uses only relative `/api/v1/...` URLs and `wss://<host>/api/v1/ws`, served from `/var/www/app` (VM1) or `/usr/share/nginx/html` (Docker).
- **Firewall** assumes the VM deployment from file 04 is working first.

## Suggested order and split

1. Backend (02) and frontend (03) can be built in parallel by the two partners; test the backend with curl first.
2. VM deployment (04), then firewall (05); collect screenshots with the hostname visible as you go.
3. Docker (06), then break and fix (07).
4. Report, ZIP and viva preparation (08). Read 01 once so both partners can explain the whole network.

Both partners should understand every file: the viva can ask either of you about any rule, request or line of code.
