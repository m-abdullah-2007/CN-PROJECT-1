# 02. Backend Specification (FastAPI + PostgreSQL)

Project 01: Secure Full-Stack Real-Time Chat App (Discord-like). Data Communication and Computer Networks Lab, ITU.
This file is self-contained: everything needed to build the backend is here. Network deployment (systemd, Nginx, firewall) is in other files and is only referenced.

## 0. Shared constants (same in every file)

```
XX            = last two digits of Partner A's roll number (use XX+100 if it is 00 or overlaps your host network)
Subnet        = 192.168.XX.0/24      Client/admin = 192.168.XX.1
VM1 (web)     = 192.168.XX.10        hostname <rollnoA>-web
VM2 (api+db)  = 192.168.XX.20        hostname <rollnoA>-api
VM3 (docker)  = 192.168.XX.30        hostname <rollnoA>-docker
API port      = 8000                 API base path = /api/v1
Database      = PostgreSQL on 127.0.0.1:5432 (VM2), db "chatdb", user "chat_app"
```

## 1. What the backend must do (from the PDF)

- Framework-based, runs on VM2 (a different machine from the frontend), the **only** component that talks to the database.
- Versioned REST API, correct HTTP methods, status codes 200, 201, 400, 401, 403, 404, 429, 500; consistent JSON; server-side validation; ORM or parameterised queries only.
- `GET /api/v1/health` returns hostname, IP, and whether the database is reachable.
- JWT auth: backend signs the token, short expiry, verified on every protected request, delivered in a cookie with **Secure, HttpOnly, SameSite** (never localStorage).
- Two roles (`user`, `admin`) enforced by server-side dependencies; at least one admin-only route; 401 = not logged in, 403 = not permitted.
- Passwords hashed (argon2 or bcrypt). At least one sensitive field encrypted at rest with an authenticated cipher (we use AES-256-GCM on the **message body**). JWT secret and encryption key from environment variables, never in code or Git.
- Plus the chat feature: WebSocket layer for live messages, presence, typing, receipts, heartbeats, reconnect with catch-up.

## 2. Project layout

```
backend/
  app/
    main.py          # app creation, router include, exception handlers, create_all on startup
    config.py        # reads environment variables
    db.py            # engine, SessionLocal, get_db
    models.py        # SQLAlchemy models
    schemas.py       # pydantic request models with validation
    errors.py        # ApiError + JSON envelope + handlers
    security.py      # password hashing, JWT, AES-GCM
    deps.py          # current_user, require_admin
    services.py      # store_message, read_messages, membership helpers
    routers/
      auth.py  channels.py  messages.py  admin.py  health.py  ws.py
    ws_manager.py    # connection registry
    cli.py           # create-admin
  requirements.txt
  Dockerfile         # see 06_Docker_Deployment.md
```

`requirements.txt`:
```
fastapi
uvicorn[standard]
sqlalchemy>=2
psycopg[binary]
argon2-cffi
PyJWT
cryptography
```

## 3. Environment variables (never commit real values)

```
DB_HOST=127.0.0.1            # "db" in Docker
DB_PORT=5432
DB_NAME=chatdb
DB_USER=chat_app
DB_PASSWORD=<DB_PASSWORD>
JWT_SECRET=<JWT_SECRET>                  # long random string
ENC_KEY=<BASE64_32_BYTE_KEY>             # python -c "import os,base64;print(base64.b64encode(os.urandom(32)).decode())"
API_BIND_IP=192.168.XX.20    # reported by /health (0.0.0.0 or container IP in Docker)
ALLOWED_ORIGIN_HOSTS=<rollnoA>-web,192.168.XX.10     # for WebSocket Origin check
JWT_TTL_SECONDS=1800
COOKIE_SECURE=true           # false ONLY for local http development
```
Local development may use SQLite (allowed by the PDF for dev only; it cannot be used from Part 2 onwards).

## 4. Response format and errors

Every route returns the same envelope:
```json
{ "ok": true,  "data": { },  "error": null }
{ "ok": false, "data": null, "error": { "code": "validation_error", "message": "..." } }
```
Only use the status codes the PDF lists. FastAPI returns **422** for validation errors by default, so convert it to **400**. A duplicate username is a 400 as well.

`errors.py`:
```python
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
import logging
log = logging.getLogger("chat")

class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message

def envelope(ok, data=None, error=None):
    return {"ok": ok, "data": data, "error": error}

def ok(data=None):
    return envelope(True, data)

def install_handlers(app):
    @app.exception_handler(ApiError)
    async def _api(request, exc):
        return JSONResponse(envelope(False, error={"code": exc.code, "message": exc.message}), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _val(request, exc):
        return JSONResponse(envelope(False, error={"code": "validation_error", "message": "Invalid input",
                            "details": jsonable_encoder(exc.errors())}), status_code=400)

    @app.exception_handler(StarletteHTTPException)          # 404 and friends
    async def _http(request, exc):
        return JSONResponse(envelope(False, error={"code": "http_error", "message": str(exc.detail)}), status_code=exc.status_code)

    @app.exception_handler(Exception)                       # unexpected, e.g. database down -> 500
    async def _any(request, exc):
        log.exception("unhandled error")
        return JSONResponse(envelope(False, error={"code": "server_error", "message": "Internal server error"}), status_code=500)
```

## 5. Database schema (PostgreSQL)

Create with SQLAlchemy `Base.metadata.create_all(engine)` on startup, or run this DDL.

```sql
CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  username      VARCHAR(32) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(10) NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  is_banned     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE conversations (
  id          SERIAL PRIMARY KEY,
  type        VARCHAR(10) NOT NULL CHECK (type IN ('channel','dm')),
  name        VARCHAR(64),
  description TEXT,
  visibility  VARCHAR(10) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
  created_by  INT REFERENCES users(id),
  last_seq    BIGINT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE members (
  conversation_id    INT REFERENCES conversations(id) ON DELETE CASCADE,
  user_id            INT REFERENCES users(id) ON DELETE CASCADE,
  joined_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_delivered_seq BIGINT NOT NULL DEFAULT 0,
  last_read_seq      BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE messages (
  id              BIGSERIAL PRIMARY KEY,
  conversation_id INT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       INT NOT NULL REFERENCES users(id),
  seq             BIGINT NOT NULL,
  body_enc        BYTEA NOT NULL,          -- AES-256-GCM ciphertext + tag
  nonce           BYTEA NOT NULL,          -- 12 random bytes per message
  client_msg_id   VARCHAR(64) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ,
  deleted_by      INT REFERENCES users(id),
  UNIQUE (conversation_id, seq),
  UNIQUE (sender_id, client_msg_id)
);
```
Notes: `seq` is a strict per-conversation order assigned by the server. `client_msg_id` makes retries after reconnect idempotent. Delivered/read state is derived from `last_delivered_seq` / `last_read_seq` per member. A DM is a conversation with `type='dm'` and exactly two members. Admin deletion is a soft delete.

## 6. Security module

`security.py`:
```python
import base64, os, time
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_ph = PasswordHasher()
_aes = AESGCM(base64.b64decode(os.environ["ENC_KEY"]))       # 32 bytes -> AES-256
_JWT_SECRET = os.environ["JWT_SECRET"]
_TTL = int(os.environ.get("JWT_TTL_SECONDS", "1800"))

def hash_password(p: str) -> str:
    return _ph.hash(p)

def verify_password(hashed: str, p: str) -> bool:
    try:
        return _ph.verify(hashed, p)
    except VerifyMismatchError:
        return False

def encrypt(plaintext: str, conversation_id: int) -> tuple[bytes, bytes]:
    nonce = os.urandom(12)                                      # never reuse a nonce with the same key
    return nonce, _aes.encrypt(nonce, plaintext.encode(), str(conversation_id).encode())

def decrypt(nonce: bytes, ciphertext: bytes, conversation_id: int) -> str:
    return _aes.decrypt(nonce, ciphertext, str(conversation_id).encode()).decode()

def make_token(user_id: int, role: str) -> tuple[str, int]:
    now = int(time.time())
    claims = {"sub": str(user_id), "role": role, "iat": now, "exp": now + _TTL}
    return jwt.encode(claims, _JWT_SECRET, algorithm="HS256"), _TTL

def read_token(token: str) -> dict:                             # raises jwt.PyJWTError if bad/expired
    return jwt.decode(token, _JWT_SECRET, algorithms=["HS256"])
```
The conversation id is used as AES-GCM *associated data*, so a ciphertext copied into another conversation fails to decrypt.

`deps.py`:
```python
import jwt
from fastapi import Depends, Request
from sqlalchemy.orm import Session
from .db import get_db
from .errors import ApiError
from .models import User
from .security import read_token

COOKIE = "access_token"

def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(COOKIE)
    if not token:
        raise ApiError(401, "not_authenticated", "Login required")
    try:
        claims = read_token(token)
    except jwt.PyJWTError:
        raise ApiError(401, "invalid_token", "Invalid or expired token")
    user = db.get(User, int(claims["sub"]))                    # role and ban status come from the DB, not the token
    if user is None:
        raise ApiError(401, "invalid_token", "Unknown user")
    if user.is_banned:
        raise ApiError(403, "banned", "This account is banned")
    return user

def require_admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise ApiError(403, "forbidden", "Admin only")
    return user
```
Loading the role from the database on every request avoids the stale-role problem (a demoted or banned user is blocked even with a valid token).

## 7. REST routes (all under `/api/v1`)

| Method and path | Auth | Success | Errors |
|---|---|---|---|
| `GET /health` | public | 200 `{hostname, ip, db_reachable, ws_connections}` | none |
| `POST /auth/register` | public | 201 | 400 (invalid, username taken) |
| `POST /auth/login` | public | 200 + cookie | 401 bad credentials, 403 banned, 429 (Nginx) |
| `POST /auth/logout` | user | 200, cookie cleared | 401 |
| `GET /auth/me` | user | 200 `{id, username, role}` | 401 |
| `PUT /auth/password` | user | 200 | 400, 401 |
| `POST /auth/refresh` (optional) | user | 200 + new cookie | 401 |
| `GET /channels` | user | 200 public channels + private ones the user belongs to | 401 |
| `POST /channels` | user | 201 | 400, 401 |
| `POST /channels/{id}/join` | user | 200 (public only) | 403 private, 404 |
| `POST /channels/{id}/members` | channel creator | 200 (`{username}`) | 400, 403, 404 |
| `POST /dms` | user | 200/201 (`{username}`, returns DM conversation) | 400, 404 |
| `GET /conversations/{id}/messages?before=<seq>&limit=50` | member | 200, bodies decrypted | 401, 403, 404 |
| `POST /conversations/{id}/messages` | member | 201 (same service as the WebSocket path) | 400, 403, 404 |
| `GET /admin/users` | **admin** | 200 | 401, **403** |
| `PATCH /admin/users/{id}` (`{is_banned}`) | **admin** | 200, open sockets closed with `4403` | 400, 403, 404 |
| `DELETE /admin/messages/{id}` | **admin** | 200, pushes `message.deleted` | 403, 404 |
| `DELETE /channels/{id}` | **admin** | 200 | 403, 404 |

This covers GET, POST, PUT, PATCH, DELETE and every required status code. A 500 can be demonstrated by stopping PostgreSQL. A 429 comes from Nginx on the login route (see 04_VM_Networking_Nginx_TLS.md).

**Validation (pydantic):** username 3 to 32 chars `[A-Za-z0-9_]`; password at least 8 chars; channel name 3 to 32 chars; description up to 200; visibility in `public|private`; message body 1 to 2000 chars. Never build SQL with string joining; use SQLAlchemy ORM / bound parameters.

### 7.1 Key route snippets

Login (note the cookie flags):
```python
@router.post("/auth/login")
def login(payload: LoginIn, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.username == payload.username))
    if user is None or not verify_password(user.password_hash, payload.password):
        raise ApiError(401, "invalid_credentials", "Invalid username or password")   # same message for both cases
    if user.is_banned:
        raise ApiError(403, "banned", "This account is banned")
    token, ttl = make_token(user.id, user.role)
    response.set_cookie("access_token", token, max_age=ttl, path="/",
                        httponly=True, secure=settings.COOKIE_SECURE, samesite="strict")
    return ok({"id": user.id, "username": user.username, "role": user.role})
```

Health:
```python
@router.get("/health")
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1")); db_ok = True
    except Exception:
        db_ok = False
    return ok({"hostname": socket.gethostname(),
               "ip": os.environ.get("API_BIND_IP", "unknown"),     # NOT gethostbyname(gethostname()) (returns 127.0.1.1)
               "db_reachable": db_ok,
               "ws_connections": manager.count()})
```

Storing a message (atomic `seq`, idempotent on `client_msg_id`):
```python
def store_message(db, conv_id: int, sender: User, body: str, client_msg_id: str):
    dup = db.scalar(select(Message).where(Message.sender_id == sender.id, Message.client_msg_id == client_msg_id))
    if dup:
        return dup, False
    seq = db.execute(update(Conversation).where(Conversation.id == conv_id)
                     .values(last_seq=Conversation.last_seq + 1)
                     .returning(Conversation.last_seq)).scalar_one()
    nonce, ct = encrypt(body, conv_id)
    msg = Message(conversation_id=conv_id, sender_id=sender.id, seq=seq,
                  body_enc=ct, nonce=nonce, client_msg_id=client_msg_id)
    db.add(msg); db.commit()
    return msg, True
```

Admin bootstrap (registration never creates admins): `python -m app.cli create-admin` reads `ADMIN_USERNAME` and `ADMIN_PASSWORD` from the environment and inserts a user with `role='admin'`.

Behind Nginx: run Uvicorn with `--proxy-headers --forwarded-allow-ips=192.168.XX.10`, and set `secure=True` explicitly on the cookie.

## 8. WebSocket layer (`GET /api/v1/ws`)

### 8.1 Event contract (the frontend implements the same list)

Client to server:
```json
{"type":"message.send","conversation_id":1,"client_msg_id":"<uuid>","body":"hello"}
{"type":"typing","conversation_id":1}
{"type":"read","conversation_id":1,"seq":42}
{"type":"sync","last_seen":{"1":40,"2":7}}
{"type":"ping"}
```
Server to client:
```json
{"type":"message.new","conversation_id":1,"message":{"id":9,"seq":43,"sender_id":2,"sender":"bob","body":"hello","created_at":"..."}}
{"type":"message.ack","client_msg_id":"<uuid>","conversation_id":1,"id":9,"seq":43}
{"type":"message.deleted","conversation_id":1,"message_id":9,"seq":43}
{"type":"receipt","conversation_id":1,"user_id":2,"delivered_seq":43,"read_seq":41}
{"type":"presence","user_id":2,"username":"bob","online":true}
{"type":"typing","conversation_id":1,"user_id":2,"username":"bob"}
{"type":"pong"}
{"type":"error","code":"forbidden","message":"Not a member of this conversation"}
```

### 8.2 Connection rules
1. **Handshake:** check the `Origin` header (if present) against `ALLOWED_ORIGIN_HOSTS`; a mismatch is rejected before the upgrade (cross-site WebSocket hijacking protection). Non-browser clients (test scripts) send no Origin and are allowed.
2. Accept, then validate the cookie. Close with **`4401`** for a missing/invalid/expired token and **`4403`** for a banned user. (Accepting first is what lets the client see the custom close code and know *not* to reconnect when banned.)
3. **Heartbeat:** the client sends `ping` about every 25 s, the server answers `pong`. If no frame arrives within about 75 s, the server closes with `4408` and marks the user offline.
4. **Token expiry:** the server closes with `4401` when the JWT's `exp` passes; the client re-authenticates and reconnects.
5. **Re-check on every event:** reload the user (ban status) and check membership for the target conversation. A ban or kick must take effect on already-open sockets.
6. **Save first, then push:** persist the message, send `message.ack` to the sender, push `message.new` to every connected member; when it reaches a recipient's socket, set their `last_delivered_seq` and send a `receipt` to the sender. Offline members get it on `sync`.
7. **Catch-up:** on `sync`, for each conversation the user belongs to, send messages with `seq` greater than `last_seen[conv]` (cap at about 200), oldest first.
8. **Limits:** message body at most 2000 chars; run Uvicorn with `--ws-max-size 65536`.
9. **One worker:** connection state is in memory, so run `--workers 1` (state this as a deliberate choice; Redis pub/sub is the scaling path).
10. **Blocking calls:** the SQLAlchemy session is synchronous; call it with `await run_in_threadpool(...)` inside async WebSocket handlers.

### 8.3 Connection manager and endpoint skeleton
```python
# ws_manager.py
class Manager:
    def __init__(self):
        self.conns: dict[int, set[WebSocket]] = {}
    async def connect(self, uid, ws):  self.conns.setdefault(uid, set()).add(ws)
    def disconnect(self, uid, ws):
        self.conns.get(uid, set()).discard(ws)
        if not self.conns.get(uid): self.conns.pop(uid, None)
    def is_online(self, uid): return uid in self.conns
    def count(self): return sum(len(s) for s in self.conns.values())
    async def send_user(self, uid, event):
        for ws in list(self.conns.get(uid, ())):
            try: await ws.send_json(event)
            except Exception: self.disconnect(uid, ws)
    async def kick(self, uid, code=4403):
        for ws in list(self.conns.get(uid, ())):
            await ws.close(code=code)
manager = Manager()
```
```python
# routers/ws.py (skeleton)
HEARTBEAT_TIMEOUT = 75

@router.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    origin = ws.headers.get("origin")
    if origin and urlparse(origin).hostname not in settings.ALLOWED_ORIGIN_HOSTS:
        await ws.close(code=1008); return                       # refused before upgrade
    await ws.accept()
    try:
        claims = read_token(ws.cookies.get("access_token", ""))
    except jwt.PyJWTError:
        await ws.close(code=4401); return
    user = await run_in_threadpool(load_user, int(claims["sub"]))
    if user is None:    await ws.close(code=4401); return
    if user.is_banned:  await ws.close(code=4403); return
    exp = claims["exp"]
    await manager.connect(user.id, ws)
    await broadcast_presence(user, online=True)
    try:
        while True:
            timeout = min(HEARTBEAT_TIMEOUT, max(1, exp - time.time()))
            try:
                event = await asyncio.wait_for(ws.receive_json(), timeout=timeout)
            except asyncio.TimeoutError:
                await ws.close(code=4401 if time.time() >= exp else 4408); break
            except ValueError:
                await ws.send_json({"type": "error", "code": "bad_json", "message": "Invalid JSON"}); continue
            if time.time() >= exp:
                await ws.close(code=4401); break
            await handle_event(user.id, event, ws)               # reloads user, checks ban + membership per event
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(user.id, ws)
        if not manager.is_online(user.id):
            await broadcast_presence(user, online=False)
```
Presence is broadcast to all connected users (fine at lab scale).

## 9. Running it

Development: `uvicorn app.main:app --reload` (SQLite or a local PostgreSQL, `COOKIE_SECURE=false`, frontend uses the Vite dev proxy, see 03_Frontend_Spec.md).

Production on VM2 (details in 04_VM_Networking_Nginx_TLS.md):
```
uvicorn app.main:app --host 192.168.XX.20 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips=192.168.XX.10 --ws-max-size 65536
```

## 10. Curl smoke tests (also the evidence for the report)

```bash
B=https://192.168.XX.10/api/v1
curl -sk $B/health
curl -sk -X POST $B/auth/register -H 'Content-Type: application/json' -d '{"username":"alice","password":"CorrectHorse1"}'   # 201
curl -sk -X POST $B/auth/register -H 'Content-Type: application/json' -d '{"username":"a","password":"x"}'                  # 400
curl -vk -c jar -X POST $B/auth/login -H 'Content-Type: application/json' -d '{"username":"alice","password":"CorrectHorse1"}' # 200, Set-Cookie flags
curl -sk -b jar $B/auth/me                                                                                                  # 200
curl -sk $B/auth/me                                                                                                         # 401
curl -sk -b jar $B/admin/users                                                                                              # 403 for a normal user
curl -sk $B/nope                                                                                                            # 404
```
Decode the JWT for the report: `echo "<JWT>" | cut -d. -f2 | base64 -d` (add `=` padding if needed). A signed token is not an encrypted token: the payload is readable by anyone, the signature only guarantees integrity.

Show encryption: `psql -h 127.0.0.1 -U chat_app -d chatdb -c "select id, encode(nonce,'hex'), encode(body_enc,'hex') from messages limit 3;"` next to the same message returned by `GET /conversations/{id}/messages`; and `select username, password_hash from users;`.

## 11. Checklist

- [ ] All routes in section 7 implemented; consistent envelope; 422 converted to 400; 404 and 500 in the same format
- [ ] Cookie has Secure, HttpOnly, SameSite on login; logout clears it
- [ ] Role and ban loaded from the DB per request; `require_admin` on every admin route
- [ ] Passwords hashed; message bodies AES-256-GCM; secrets only in environment variables; `.env` ignored by Git
- [ ] `/health` shows hostname, correct lab IP and `db_reachable`
- [ ] WebSocket: origin check, 4401/4403/4408 close codes, heartbeat, per-event checks, catch-up, idempotent sends
- [ ] Ban closes open sockets; admin delete pushes `message.deleted`
- [ ] One Uvicorn worker; DB calls off the event loop

## 12. Viva questions to be ready for

- Why is the JWT in an HttpOnly cookie instead of localStorage? (JavaScript cannot read it, so XSS cannot steal it.)
- What do Secure and SameSite do? Why is a signed token not encrypted?
- Why load the role from the database instead of trusting the token?
- What is a GCM nonce, and what happens if it is reused? What is the associated data for?
- What happens to an open WebSocket when the token expires or the user is banned?
- Why one worker? What breaks with two? (Presence and routing live in memory.)
- How do `seq` and `client_msg_id` give ordering and de-duplication?
