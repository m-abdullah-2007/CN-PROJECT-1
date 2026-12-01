import asyncio
import logging
import time
from urllib.parse import urlparse

import jwt
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocketState

from .. import chat, services
from ..config import settings
from ..db import with_db
from ..deps import COOKIE
from ..errors import ApiError
from ..schemas import MessageIn
from ..security import read_token
from ..ws_manager import manager

log = logging.getLogger("chat")
router = APIRouter()

HEARTBEAT_TIMEOUT = 75
# seconds of silence before the server drops a client (about 3 missed 25 s pings)


async def handle_event(uid: int, event, ws: WebSocket) -> bool:
    """Handle one client event. Returns False if the connection was closed."""
    etype = event.get("type") if isinstance(event, dict) else None
    if etype == "ping":
        await ws.send_json({"type": "pong"})
        return True

    # Re-check the user on EVERY event so a ban takes effect on already-open sockets.
    user = await run_in_threadpool(with_db, services.load_user, uid)
    if user is None:
        await ws.close(code=4401)
        return False
    if user.is_banned:
        await ws.close(code=4403)
        return False

    try:
        if etype == "message.send":
            data = MessageIn(
                body=event.get("body", ""),
                client_msg_id=event.get("client_msg_id", ""),
            )
            conv_id = int(event["conversation_id"])
            msg = await chat.send_message(
                user.id, conv_id, data.body, data.client_msg_id
            )
            await ws.send_json(
                {
                    "type": "message.ack",
                    "client_msg_id": data.client_msg_id,
                    "conversation_id": conv_id,
                    "id": msg["id"],
                    "seq": msg["seq"],
                }
            )
        elif etype == "typing":
            await chat.handle_typing(user, int(event["conversation_id"]))
        elif etype == "read":
            await chat.handle_read(
                user.id, int(event["conversation_id"]), int(event["seq"])
            )
        elif etype == "sync":
            events, touched = await chat.handle_sync(
                user.id, event.get("last_seen") or {}
            )
            for ev in events:
                await ws.send_json(ev)
            for cid, seq in touched:
                await chat.mark_delivered_and_notify(cid, user.id, seq)
        else:
            await ws.send_json(
                {
                    "type": "error",
                    "code": "unknown_event",
                    "message": f"Unknown event type: {etype}",
                }
            )
    except ApiError as exc:
        await ws.send_json(
            {"type": "error", "code": exc.code, "message": exc.message}
        )
    except (ValidationError, KeyError, ValueError, TypeError):
        await ws.send_json(
            {
                "type": "error",
                "code": "validation_error",
                "message": "Invalid event",
            }
        )
    return True


@router.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    # 1) Cross-site WebSocket hijacking protection: a browser always sends Origin.
    origin = ws.headers.get("origin")
    if origin and urlparse(origin).hostname not in settings.ALLOWED_ORIGIN_HOSTS:
        await ws.close(code=1008)
        # refused before the upgrade (plain HTTP 403)
        return

    # 2) Accept, then authenticate, so the client can read a custom close code.
    await ws.accept()
    try:
        claims = read_token(ws.cookies.get(COOKIE, ""))
    except jwt.PyJWTError:
        await ws.close(code=4401)
        return

    user = await run_in_threadpool(
        with_db, services.load_user, int(claims["sub"])
    )
    if user is None:
        await ws.close(code=4401)
        return
    if user.is_banned:
        await ws.close(code=4403)
        return

    uid, uname, exp = user.id, user.username, int(claims["exp"])
    first = manager.register(uid, uname, ws)
    try:
        for other_id, other_name in manager.online_users():
            # tell the newcomer who is online
            if other_id != uid:
                await ws.send_json(
                    {
                        "type": "presence",
                        "user_id": other_id,
                        "username": other_name,
                        "online": True,
                    }
                )
        if first:
            await manager.broadcast_all(
                {
                    "type": "presence",
                    "user_id": uid,
                    "username": uname,
                    "online": True,
                }
            )

        while True:
            remaining = exp - time.time()
            if remaining <= 0:
                # token expired: client must re-authenticate
                await ws.close(code=4401)
                break
            try:
                event = await asyncio.wait_for(
                    ws.receive_json(),
                    timeout=min(HEARTBEAT_TIMEOUT, remaining),
                )
            except asyncio.TimeoutError:
                await ws.close(
                    code=4401 if time.time() >= exp else 4408
                )
                # 4408 = heartbeat timeout
                break
            except ValueError:
                await ws.send_json(
                    {
                        "type": "error",
                        "code": "bad_json",
                        "message": "Invalid JSON",
                    }
                )
                continue
            if not await handle_event(uid, event, ws):
                break
    except WebSocketDisconnect:
        pass
    except Exception:
        if ws.application_state == WebSocketState.CONNECTED:
            # ignore errors caused by an already-closed socket
            log.exception("websocket error")
    finally:
        if manager.unregister(uid, ws):
            await manager.broadcast_all(
                {
                    "type": "presence",
                    "user_id": uid,
                    "username": uname,
                    "online": False,
                }
            )