# Break and Fix Results

| Fault | Symptom | Tool used | Root cause | Fix |
|---|---|---|---|---|
| 1. Backend bound to 127.0.0.1 | 502 Bad Gateway on `/api/v1/health` | `ss -tulnp`, `journalctl` | The `chat-api.service` was configured to bind to `127.0.0.1` instead of the VM2 network IP. | Changed `--host` back to `192.168.17.20` in the service file, reloaded daemon, and restarted the service. |
| 2. Database access blocked by pg_hba | `"db_reachable": false` in health check | `curl -v --cacert`, `journalctl` | The `pg_hba.conf` file was edited to change the allowed IP from `127.0.0.1/32` to a fake IP (`10.0.0.88/32`). | Restored the original `pg_hba.conf` from backup, reloaded PostgreSQL, and restarted the backend service. |
| 3. Wrong subnet mask on VM2 | Ping fails; 502 Bad Gateway or timeout | `ping`, `ip -br addr` | The subnet mask on the `enp0s8` interface was set to `/30` instead of `/24`, breaking routing between VM1 and VM2. | Deleted the `/30` address and re-added the correct `192.168.17.20/24` address. |
| 4. Firewall allows wrong source | 504 Gateway Timeout after ~60s hang | `time curl -v --cacert`, `ufw status numbered` | `ufw` was configured to allow traffic on port 8000 from the wrong IP (`192.168.17.99`), silently dropping VM1's packets. | Deleted the wrong rule and added a new rule allowing port 8000 from the correct IP (`192.168.17.10`). |
| 5. Certificate with wrong name | `SSL: no alternative certificate subject name matches` | `openssl s_client`, `openssl x509` | A new certificate was generated using the wrong hostname (`wrong-host.lab`) instead of the correct web server hostname. | Restored the correct certificate files from the backup directory and reloaded Nginx. |
| 6. Nginx proxies to wrong port | 502 Bad Gateway on `/api/` | `curl -v --cacert`, `tail /var/log/nginx/error.log`, `grep proxy_pass` | The Nginx configuration was modified to proxy requests to port `8001` instead of `8000`, where nothing was listening. | Restored the original Nginx config file from backup, tested the config, and reloaded Nginx. |



## Who Injected, Who Fixed
| # | Injected by | Fixed by | Time taken | Order of tools used |
|---|---|---|---|---|
| 1 | Partner A (self, VM2) | Partner B (self, Host) | [FILL] min | `curl -vk`, `ip -br addr`, `ip route`, `ping -c 2`, `getent hosts`, `ss -tulnp`, `journalctl` |
| 2 | Partner A (self, VM2) | Partner B (self, Host) | [FILL] min | `curl -v --cacert`, `journalctl`, `grep pg_hba.conf` |
| 3 | Partner A (self, VM2 Console) | Partner B (self, VM2 Console) | [FILL] min | `ping`, `curl -vk`, `ip -br addr` |
| 4 | Partner B (self, VM2 Console) | Partner A (self, VM2 Console) | [FILL] min | `time curl -vk`, `nc -vz -w 3`, `sudo ufw status numbered` |
| 5 | Partner B (self, VM1) | Partner A (self, VM1) | [FILL] min | `curl -v --cacert`, `openssl s_client`, `openssl x509` |
| 6 | Partner A (self, VM1) | Partner B (self, VM1) | [FILL] min | `curl -vk`, `sudo tail /var/log/nginx/error.log`, `grep proxy_pass` |