from fastapi import WebSocket


class Manager:
    """In-memory registry of open WebSockets. This is why the API runs with ONE
    worker."""

    def __init__(self) -> None:
        self.conns: dict[int, set[WebSocket]] = {}
        self.names: dict[int, str] = {}

    def register(self, uid: int, name: str, ws: WebSocket) -> bool:
        """Returns True if this is the user's first open connection (user just
        came online)."""
        first = uid not in self.conns
        self.conns.setdefault(uid, set()).add(ws)
        self.names[uid] = name
        return first

    def unregister(self, uid: int, ws: WebSocket) -> bool:
        """Returns True if the user now has no connections left (user went
        offline)."""
        sockets = self.conns.get(uid)
        if sockets is None:
            return False
        sockets.discard(ws)
        if not sockets:
            del self.conns[uid]
            self.names.pop(uid, None)
            return True
        return False

    def is_online(self, uid: int) -> bool:
        return uid in self.conns

    def count(self) -> int:
        return sum(len(s) for s in self.conns.values())

    def online_users(self) -> list[tuple[int, str]]:
        return [(uid, self.names.get(uid, "")) for uid in self.conns]

    async def send_user(self, uid: int, event: dict) -> bool:
        """Send to every socket of a user. Returns True if at least one socket
        accepted it."""
        sent = False
        for ws in list(self.conns.get(uid, ())):
            try:
                await ws.send_json(event)
                sent = True
            except Exception:
                pass  # the socket's own handler loop will notice and clean up
        return sent

    async def broadcast_all(self, event: dict) -> None:
        for uid in list(self.conns):
            await self.send_user(uid, event)

    async def kick(self, uid: int, code: int = 4403) -> None:
        for ws in list(self.conns.get(uid, ())):
            try:
                await ws.close(code=code)
            except Exception:
                pass


manager = Manager()