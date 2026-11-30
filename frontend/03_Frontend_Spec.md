# 03. Frontend Specification (React + Vite)

Project 01: Secure Full-Stack Real-Time Chat App (Discord-like). Data Communication and Computer Networks Lab, ITU.
Self-contained: the API and WebSocket contracts the frontend depends on are repeated here.

## 0. Shared constants

```
XX = last two digits of Partner A's roll number (XX+100 if 00 or overlapping your host network)
VM1 (web) = 192.168.XX.10  hostname <rollnoA>-web      Client/admin = 192.168.XX.1
API base path = /api/v1 (relative URLs only)           WebSocket = wss://<same host>/api/v1/ws
```

## 1. Requirements from the PDF

- Built with a framework (React). Plain HTML/JS pages are not accepted.
- Pages: **registration, login, change password**, and **a page with a form of at least three fields together with a list of stored records**.
- Built for production (`npm run build`) and copied to VM1 (for example with `scp`) to be served as static files by Nginx.
- Calls the API with **relative URLs** (`/api/v1/...`). Contains **no secrets and no cryptography**.
- The JWT lives in an HttpOnly cookie, so JavaScript cannot read it. The frontend learns the current user and role from `GET /api/v1/auth/me`. Never store a token in localStorage or sessionStorage.
- Same-origin with the API (served through Nginx), so CORS is not needed.

## 2. Pages and components

| Page / component | What it does |
|---|---|
| `/register` | username + password form, shows validation errors from the API (400) |
| `/login` | `POST /auth/login`; shows 401 (wrong credentials), 403 (banned), 429 (too many attempts) |
| `/password` | current password + new password, `PUT /auth/password` |
| `/` Chat | sidebar (channels, DMs, online users), message pane, composer, typing indicator, delivery ticks, connection status banner, admin controls for admins |
| `/channels/new` | **the required form + list**: name, description, visibility (public/private), plus the list of existing channels (`GET /channels`) |
| `/admin` (admin only) | user table from `GET /admin/users` with ban/unban buttons (`PATCH /admin/users/{id}`) |
| Route guard | calls `GET /auth/me` on load; 401 means redirect to `/login`; hides `/admin` unless role is `admin` |

The role check in the UI is only for convenience. The backend enforces permissions, and the viva may ask about this.

## 3. Project layout

```
frontend/
  index.html
  vite.config.js
  package.json
  src/
    main.jsx
    App.jsx                 # routes + guards
    api.js                  # fetch wrapper
    auth.jsx                # AuthContext (user, role, login, logout)
    chat/
      socket.js             # ChatSocket: heartbeat, reconnect, queue
      store.js              # reducer for conversations, messages, presence, typing
      ChatPage.jsx  Sidebar.jsx  MessagePane.jsx  Composer.jsx
    pages/
      Login.jsx  Register.jsx  ChangePassword.jsx  CreateChannel.jsx  Admin.jsx
```

## 4. API client

All requests use relative URLs and the standard envelope `{ ok, data, error }`.

```js
// src/api.js
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',                 // sends the HttpOnly cookie
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON error page */ }
  if (!res.ok || !json?.ok) {
    const err = new Error(json?.error?.message || res.statusText);
    err.status = res.status;                    // 400, 401, 403, 404, 429, 500
    err.code = json?.error?.code;
    throw err;
  }
  return json.data;
}
```
Handle status codes in the UI: 400 show field errors; 401 go to login; 403 show "not permitted" or "banned"; 429 show "too many attempts, wait a minute"; 500 show a generic error.

Auth context: on startup call `api('/auth/me')`; success sets `user`, 401 means logged out. `login()` calls `POST /auth/login` then refreshes `/auth/me`. `logout()` calls `POST /auth/logout`.

## 5. WebSocket contract (must match the backend)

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
{"type":"error","code":"forbidden","message":"..."}
```
Close codes: `4401` token expired/invalid (re-check `/auth/me`; if still logged in, reconnect; otherwise go to login), `4403` banned or forbidden (**stop**, show a message), `4408` heartbeat timeout, anything else = network trouble (reconnect with backoff).

## 6. Socket manager (heartbeat, reconnect, catch-up)

```js
// src/chat/socket.js
export class ChatSocket {
  constructor({ onEvent, onStatus, getLastSeen }) {
    Object.assign(this, { onEvent, onStatus, getLastSeen });
    this.attempt = 0; this.pending = new Map();      // client_msg_id -> event awaiting ack
    this.closedByUs = false;
  }

  connect() {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = new WebSocket(`${scheme}://${location.host}/api/v1/ws`);
    this.onStatus('connecting');

    this.ws.onopen = () => {
      this.attempt = 0; this.onStatus('online');
      this.send({ type: 'sync', last_seen: this.getLastSeen() });   // catch up on what we missed
      for (const ev of this.pending.values()) this.send(ev);        // resend unacked messages (same client_msg_id)
      this.startHeartbeat();
    };

    this.ws.onmessage = (e) => {
      const ev = JSON.parse(e.data);
      if (ev.type === 'pong') { this.lastPong = Date.now(); return; }
      if (ev.type === 'message.ack') this.pending.delete(ev.client_msg_id);
      this.onEvent(ev);
    };

    this.ws.onclose = (e) => {
      this.stopHeartbeat();
      if (this.closedByUs) return;
      if (e.code === 4403) { this.onStatus('banned'); return; }     // do not reconnect
      if (e.code === 4401) { this.onStatus('auth'); return; }       // caller re-checks /auth/me, then calls connect()
      this.onStatus('reconnecting'); this.scheduleReconnect();
    };
    this.ws.onerror = () => {};                                      // onclose follows
  }

  scheduleReconnect() {
    const base = Math.min(30000, 1000 * 2 ** this.attempt++);        // 1s, 2s, 4s ... 30s
    setTimeout(() => this.connect(), base * (0.5 + Math.random() / 2)); // jitter
  }

  startHeartbeat() {
    this.lastPong = Date.now();
    this.hb = setInterval(() => {
      if (Date.now() - this.lastPong > 70000) { this.ws.close(); return; }   // no pong: treat as dead
      this.send({ type: 'ping' });
    }, 25000);
  }
  stopHeartbeat() { clearInterval(this.hb); }

  send(ev) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(ev)); }

  sendMessage(conversation_id, body) {
    const ev = { type: 'message.send', conversation_id, body, client_msg_id: crypto.randomUUID() };
    this.pending.set(ev.client_msg_id, ev);           // shown as "sending" until the ack arrives
    this.send(ev);
    return ev.client_msg_id;
  }
  close() { this.closedByUs = true; this.stopHeartbeat(); this.ws?.close(); }
}
```
Notes: `crypto.randomUUID()` is only available in secure contexts (HTTPS or localhost), which is another reason the app is HTTPS-only. Browsers cannot send protocol-level WebSocket pings, so the heartbeat is the JSON `ping`/`pong`.

## 7. Chat behaviour

- **Loading history:** `GET /conversations/{id}/messages?limit=50`; older pages with `before=<seq>`.
- **Message states for your own messages:** *sending* (in `pending`) then *sent* (ack received) then *delivered* (`receipt.delivered_seq >= seq`) then *read* (`receipt.read_seq >= seq`). In channels show only sent, or "seen by N".
- **Ordering:** sort by `seq` within a conversation, never by local time. Ignore a `message.new` whose `seq` you already have (duplicates after catch-up).
- **Last seen map for `sync`:** keep the highest `seq` received per conversation.
- **Typing indicator:** send `typing` at most once every 2 s while the user types; show "bob is typing" for 3 s after the last event.
- **Read receipts:** when a conversation is open and focused, send `read` with the latest `seq`.
- **Presence:** maintain a set of online user ids from `presence` events; fetch the initial list from the first `presence` burst or an endpoint if you add one.
- **Deleted messages:** on `message.deleted` replace the text with a "message removed by a moderator" tombstone.
- **Connection banner:** show *connecting / online / reconnecting / banned* from `onStatus`.
- **Admin controls:** show a delete button on messages and a ban button only when `user.role === 'admin'`; the server still enforces it (a normal user calling the route gets 403).

## 8. Create-channel form (the PDF's required "form with 3+ fields + list")

Fields: **name** (3 to 32 chars), **description** (up to 200 chars), **visibility** (public or private). Submit with `POST /channels`; on 201 refresh the list below it (`GET /channels`) showing name, description, visibility, and a Join button for public channels. Show API validation errors (400) next to the fields.

## 9. Development setup

`vite.config.js` (proxy so relative URLs work locally and WebSockets are forwarded):
```js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8000', ws: true } } },
});
```
Run the backend locally with `COOKIE_SECURE=false` for plain-HTTP development only; on the VMs it must be `true`.

## 10. Build and deploy to VM1

```bash
npm ci
npm run build                       # output in dist/
scp -r dist/* <user>@192.168.XX.10:/var/www/app/
```
On VM1 create the web root once: `sudo mkdir -p /var/www/app && sudo chown $USER /var/www/app`. Nginx serves it with `try_files $uri /index.html;` so client-side routes work on refresh (see 04_VM_Networking_Nginx_TLS.md). For Docker, `dist/` is copied into the web image instead (see 06_Docker_Deployment.md).

## 11. Checklist

- [ ] Register, login, change-password pages with API error handling (400, 401, 403, 429)
- [ ] Create-channel form (3 fields) with the channel list
- [ ] No token in JavaScript storage; no secrets or crypto in the frontend; relative URLs only
- [ ] `/auth/me` drives login state and the admin UI
- [ ] WebSocket manager: heartbeat, exponential backoff with jitter, resend unacked, `sync` on reconnect
- [ ] Handles close codes 4401 and 4403 differently from network drops
- [ ] Typing, presence, message states, deleted tombstones
- [ ] Production build copied to VM1 and served over HTTPS

## 12. Viva questions to be ready for

- Why can the frontend not read the JWT, and how does it know who is logged in?
- Why must the UI hide admin buttons *and* the backend still return 403?
- What happens in the UI when the connection drops, when the token expires, and when the user is banned?
- Why sort by `seq` instead of timestamps? Why a `client_msg_id`?
- Why use `wss://` and a relative host (`location.host`) instead of hard-coding an IP?
