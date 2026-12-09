"""Usage: python tools/ws_loadtest.py https://192.168.NN.10 <username> <password> [count]
Needs: pip install requests websockets
Opens many WebSockets with one user's cookie and sends pings. Then watch
/api/v1/health (ws_connections) and `ss -tn` on VM2."""
import asyncio
import json
import ssl
import sys

import requests
import websockets

base, user, pwd = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3]
count = int(sys.argv[4]) if len(sys.argv) > 4 else 50

session = requests.Session()
session.verify = False  # self-signed certificate in the lab
requests.packages.urllib3.disable_warnings()
r = session.post(f"{base}/api/v1/auth/login", json={"username": user, "password": pwd})
r.raise_for_status()
cookie = session.cookies.get("access_token")
url = base.replace("https://", "wss://").replace("http://", "ws://") + "/api/v1/ws"

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE


async def client(i: int):
    headers = {"Cookie": f"access_token={cookie}"}
    try:
        conn = websockets.connect(url, ssl=ctx, additional_headers=headers)
    except TypeError:  # older websockets versions
        conn = websockets.connect(url, ssl=ctx, extra_headers=headers)
    async with conn as ws:
        while True:
            await ws.send(json.dumps({"type": "ping"}))
            await asyncio.wait_for(ws.recv(), timeout=30)
            await asyncio.sleep(25)


async def main():
    tasks = [asyncio.create_task(client(i)) for i in range(count)]
    print(f"opening {count} sockets; Ctrl+C to stop")
    await asyncio.gather(*tasks, return_exceptions=True)


asyncio.run(main())
