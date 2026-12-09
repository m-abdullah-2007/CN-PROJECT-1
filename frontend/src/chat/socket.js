// Close codes from the server: 4401 token expired/invalid, 4403 banned/forbidden, 4408 heartbeat timeout.
export class ChatSocket {
  constructor({ onEvent, onStatus, getLastSeen }) {
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.getLastSeen = getLastSeen;
    this.attempt = 0;
    this.pending = new Map(); // client_msg_id -> message.send event waiting for its ack
    this.closedByUs = false;
    this.timer = null;
    this.hb = null;
    this.ws = null;
  }

  connect() {
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = new WebSocket(`${scheme}://${window.location.host}/api/v1/ws`);
    this.onStatus('connecting');

    this.ws.onopen = () => {
      this.attempt = 0;
      this.onStatus('online');
      this.send({ type: 'sync', last_seen: this.getLastSeen() });
      for (const ev of this.pending.values()) {
        this.send(ev);
      }
      this.startHeartbeat();
    };

    this.ws.onmessage = (e) => {
      let ev;
      try {
        ev = JSON.parse(e.data);
      } catch {
        return;
      }
      if (ev.type === 'pong') {
        this.lastPong = Date.now();
        return;
      }
      if (ev.type === 'message.ack') {
        this.pending.delete(ev.client_msg_id);
      }
      this.onEvent(ev);
    };

    this.ws.onclose = (e) => {
      this.stopHeartbeat();
      if (this.closedByUs) return;
      if (e.code === 4403) {
        this.onStatus('banned');
        return;
      }
      if (e.code === 4401) {
        this.onStatus('auth');
        return;
      }
      this.onStatus('reconnecting');
      this.scheduleReconnect();
    };

    this.ws.onerror = () => {
      /* onclose follows */
    };
  }

  scheduleReconnect() {
    window.clearTimeout(this.timer);
    const base = Math.min(30000, 1000 * 2 ** this.attempt++);
    const jitter = base * (0.85 + Math.random() * 0.3);
    this.timer = window.setTimeout(() => this.connect(), Math.min(30000, jitter));
  }

  reconnectNow() {
    if (this.closedByUs) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;
    window.clearTimeout(this.timer);
    this.attempt = 0;
    this.connect();
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.lastPong = Date.now();
    this.hb = window.setInterval(() => {
      if (Date.now() - this.lastPong > 70000) {
        this.ws?.close();
        return;
      }
      this.send({ type: 'ping' });
    }, 25000);
  }

  stopHeartbeat() {
    window.clearInterval(this.hb);
  }

  send(ev) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(ev));
      return true;
    }
    return false;
  }

  sendMessage(conversation_id, body) {
    const ev = {
      type: 'message.send',
      conversation_id,
      body,
      client_msg_id: crypto.randomUUID(),
    };
    this.pending.set(ev.client_msg_id, ev);
    this.send(ev);
    return ev.client_msg_id;
  }

  close() {
    this.closedByUs = true;
    window.clearTimeout(this.timer);
    this.stopHeartbeat();
    if (this.ws) this.ws.close();
  }
}
