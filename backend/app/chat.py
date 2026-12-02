"""Message fan-out shared by the REST routes and the WebSocket handler."""

from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from . import services
from .db import with_db
from .errors import ApiError
from .models import Message, User
from .ws_manager import manager


async def send_message(
    user_id: int, conv_id: int, body: str, client_msg_id: str
) -> dict:
    """Store first, then push to every connected member. Returns the stored
    message (JSON dict)."""

    def _store(db):
        user = db.get(User, user_id)
        if user is None or user.is_banned:
            raise ApiError(403, "banned", "Account is banned")
        services.require_member(db, conv_id, user)
        msg, created = services.store_message(db, conv_id, user, body, client_msg_id)
        return (
            services.serialize_message(msg, user.username),
            created,
            services.member_ids(db, conv_id),
        )

    payload, created, members = await run_in_threadpool(with_db, _store)
    if created:
        event = {
            "type": "message.new",
            "conversation_id": conv_id,
            "message": payload,
        }
        for uid in members:
            delivered = await manager.send_user(uid, event)
            if delivered and uid != user_id:
                await mark_delivered_and_notify(conv_id, uid, payload["seq"])
    return payload


async def mark_delivered_and_notify(conv_id: int, user_id: int, seq: int) -> None:
    delivered_seq = await run_in_threadpool(
        with_db, services.mark_delivered, conv_id, user_id, seq
    )
    await notify_receipt(conv_id, user_id, delivered_seq, None)


async def notify_receipt(
    conv_id: int, user_id: int, delivered_seq, read_seq
) -> None:
    members = await run_in_threadpool(with_db, services.member_ids, conv_id)
    event = {
        "type": "receipt",
        "conversation_id": conv_id,
        "user_id": user_id,
        "delivered_seq": delivered_seq,
        "read_seq": read_seq,
    }
    for uid in members:
        if uid != user_id:
            await manager.send_user(uid, event)


async def handle_read(user_id: int, conv_id: int, seq: int) -> None:
    result = await run_in_threadpool(
        with_db, services.mark_read, conv_id, user_id, seq
    )
    if result is not None:
        await notify_receipt(conv_id, user_id, result[0], result[1])


async def handle_typing(user: User, conv_id: int) -> None:
    members = await run_in_threadpool(with_db, services.member_ids, conv_id)
    if user.id not in members:
        raise ApiError(
            403, "forbidden", "You are not a member of this conversation"
        )
    event = {
        "type": "typing",
        "conversation_id": conv_id,
        "user_id": user.id,
        "username": user.username,
    }
    for uid in members:
        if uid != user.id:
            await manager.send_user(uid, event)


async def handle_sync(user_id: int, last_seen):
    """Replay messages the client missed. Only conversations present in
    last_seen are replayed."""
    if not isinstance(last_seen, dict):
        raise ApiError(400, "validation_error", "last_seen must be an object")

    def _sync(db):
        events, touched = [], []
        for key, last in last_seen.items():
            try:
                cid, last = int(key), int(last)
            except (TypeError, ValueError):
                continue
            if not services.is_member(db, cid, user_id):
                continue
            rows = db.execute(
                select(Message, User.username)
                .join(User, User.id == Message.sender_id)
                .where(Message.conversation_id == cid, Message.seq > last)
                .order_by(Message.seq.asc())
                .limit(200)
            ).all()
            for m, name in rows:
                events.append(
                    {
                        "type": "message.new",
                        "conversation_id": cid,
                        "message": services.serialize_message(m, name),
                    }
                )
            if rows:
                touched.append((cid, rows[-1][0].seq))
        return events, touched

    return await run_in_threadpool(with_db, _sync)


async def broadcast_deleted(conv_id: int, message_id: int, seq: int) -> None:
    members = await run_in_threadpool(with_db, services.member_ids, conv_id)
    event = {
        "type": "message.deleted",
        "conversation_id": conv_id,
        "message_id": message_id,
        "seq": seq,
    }
    for uid in members:
        await manager.send_user(uid, event)