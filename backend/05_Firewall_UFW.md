# 05. Firewall Configuration with UFW (Part 4)

Project 01: Secure Full-Stack Real-Time Chat App. Data Communication and Computer Networks Lab, ITU.
Self-contained runbook. Assumes VM1 (Nginx) and VM2 (backend + PostgreSQL) are already working (see `04_VM_Networking_Nginx_TLS.md`).

## 0. Shared constants

```
XX = last two digits of Partner A's roll number (XX+100 if needed)
Client/admin IP 192.168.XX.1    VM1 (web) 192.168.XX.10    VM2 (api+db) 192.168.XX.20    VM3 (docker) 192.168.XX.30
API port 8000   DB port 5432 (PostgreSQL)
```
Every screenshot must show the hostname in the prompt.

## 1. Policy

Default **deny incoming**, allow outgoing, and allow only what is required (least privilege):

| Server | Port | Allowed source | Purpose |
|---|---|---|---|
| VM1 (web) | 443/tcp | Anywhere | HTTPS and WSS |
| VM1 (web) | 80/tcp | Anywhere (only if redirecting) | HTTP to HTTPS redirect |
| VM1 (web) | 22/tcp | your admin IP only (`192.168.XX.1`) | SSH administration |
| VM2 (api) | 8000/tcp | `192.168.XX.10` only | API access from Nginx on VM1 |
| VM2 (api) | 22/tcp | your admin IP only | SSH administration |
| VM2 (api) | 5432/tcp | **nobody (no rule)** | database is local to VM2, never opened |

## 2. Before enabling: baseline scan (needed for the report)

From a **third machine** (the host or the Docker VM), run against each VM **before** enabling UFW and save the output:
```bash
nmap -Pn -p 22,80,443,8000,5432 192.168.XX.10
nmap -Pn -p 22,80,443,8000,5432 192.168.XX.20
```
Expected before: VM1 22/80/443 open; VM2 22 and 8000 open; **5432 closed** on VM2 (nothing listens on that interface, so the kernel answers with a reset).

## 3. Commands (order matters, so you do not lock yourself out)

Add the SSH rule **before** `ufw enable`, and keep your SSH session open while you test.

VM1:
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 192.168.XX.1 to any port 22 proto tcp
sudo ufw allow 443/tcp
sudo ufw allow 80/tcp
sudo ufw enable
```
VM2 (same defaults and SSH rule, then the API rule instead of 443 and 80):
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 192.168.XX.1 to any port 22 proto tcp
sudo ufw allow from 192.168.XX.10 to any port 8000 proto tcp
sudo ufw enable
```
Submit from both VMs: `sudo ufw status verbose` and `sudo ufw status numbered` (they also go in the ZIP).

Notes: UFW's default rules still answer ICMP echo, so `ping` keeps working. Do **not** use UFW on the Docker VM, because published Docker ports bypass UFW through Docker's own iptables rules.

## 4. After enabling: prove the rules work

Repeat the nmap scans from the third machine, and run the tests. Use the **Docker VM** as the scanner if you also want to see port 22 as filtered (from the host/admin IP, 22 stays open).

| Test | From | To | Expected | Observed |
|---|---|---|---|---|
| HTTPS request (`curl -vk https://192.168.XX.10/api/v1/health`) | Client | VM1:443 | Allowed | |
| WebSocket (`wss://`) via VM1 | Client | VM1:443 | Allowed | |
| API connection (`nc -vz 192.168.XX.20 8000`) | Client | VM2:8000 | Blocked | |
| API connection (`nc -vz 192.168.XX.20 8000`) | VM1 | VM2:8000 | Allowed | |
| Database connection (`nc -vz 192.168.XX.20 5432`) | Client | VM2:5432 | Not reachable | |
| Database connection | VM1 | VM2:5432 | Not reachable | |
| Database connection | VM2 (backend) | 127.0.0.1:5432 | Allowed | |
| Any other port (`nc -vz 192.168.XX.10 8080`) | Client | VM1:8080 | Blocked | |

Expected after: VM2 8000 and 5432 **filtered** from the client; VM1 only 80/443 open (22 only from the admin IP). Also check the application still works through VM1 (login, chat, health shows `db_reachable: true`).

**Application-layer vs firewall block (Part 1 evidence):** a 401/403 completes the TCP handshake and returns an HTTP response immediately; a firewall DROP gives a timeout, a REJECT gives an immediate "connection refused". Capture one of each against the same target.

## 5. Written answers

- **Closed before, filtered after (port 5432):** before UFW nothing listens on that interface, so the host replies with a TCP reset (*closed*). After UFW the packet is dropped before reaching any socket, so there is no reply (*filtered*).
- **`ufw deny` vs `ufw reject`:** `deny` silently drops the packet (nmap shows *filtered*, connections time out); `reject` sends an error back (TCP RST or ICMP unreachable), so nmap shows *closed* and the failure is immediate.
- **Why no rule for reply packets:** UFW is stateful (connection tracking). Replies belonging to an allowed, established connection are accepted automatically.
- **Why rule order matters:** rules are evaluated top-down and the first match wins, so a deny placed before an allow hides the allow.
- **Why keep both protections for the database (listens only on 127.0.0.1 and no firewall rule):** defence in depth and **least privilege**. If one layer is misconfigured (for example someone changes `listen_addresses`), the other still protects the database, even though VM1 and VM2 are in the same subnet.

## 6. Useful UFW commands

```bash
sudo ufw status numbered
sudo ufw delete <number>                     # remove a rule by number
sudo ufw insert 1 allow from 192.168.XX.10 to any port 8000 proto tcp     # put a rule at the top
sudo ufw reload
sudo ufw disable                             # emergency: if you locked yourself out, use the VM console
sudo ss -tulnp                               # what is actually listening
sudo tail -f /var/log/ufw.log                # needs: sudo ufw logging on
```
Viva prep: be able to open a port for one IP only live, for example `sudo ufw allow from 192.168.XX.1 to any port 8000 proto tcp`, and then delete it.

## 7. Checklist

- [ ] nmap before and after, for both VMs, from a third machine
- [ ] `ufw status verbose` and `ufw status numbered` from both VMs
- [ ] Filled test table
- [ ] Explanation of closed vs filtered, deny vs reject, stateful, order, defence in depth
- [ ] App still works through VM1 after the firewall is on
