from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import chat
from ..db import get_db
from ..deps import require_admin
from ..errors import ApiError, ok
from ..models import Message, User
from ..schemas import UserPatchIn
from ..ws_manager import manager

router = APIRouter(tags=["admin"])


def _user_row(u: User) -> dict:
    return {
        "id": u.id,
        "username": u.username,
        "role": u.role,
        "is_banned": u.is_banned,
        "online": manager.is_online(u.id),
        "created_at": u.created_at.isoformat() if u.created_at else None,
    }


@router.get("/admin/users")
def list_users(
    admin: User = Depends(require_admin), db: Session = Depends(get_db)
):
    return ok(
        [_user_row(u) for u in db.scalars(select(User).order_by(User.id))]
    )


@router.patch("/admin/users/{user_id}")
async def update_user(
    user_id: int,
    payload: UserPatchIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = db.get(User, user_id)
    if target is None:
        raise ApiError(404, "not_found", "User not found")
    if target.id == admin.id:
        raise ApiError(400, "invalid", "You cannot modify your own account")
    if payload.is_banned is None and payload.role is None:
        raise ApiError(400, "validation_error", "Nothing to change")
    if payload.is_banned is not None:
        target.is_banned = payload.is_banned
    if payload.role is not None:
        target.role = payload.role
    db.commit()
    if target.is_banned:
        # close the banned user's open sockets immediately
        await manager.kick(target.id, 4403)
    return ok(_user_row(target))


@router.delete("/admin/messages/{message_id}")
async def delete_message(
    message_id: int,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    msg = db.get(Message, message_id)
    if msg is None:
        raise ApiError(404, "not_found", "Message not found")
    if msg.deleted_at is None:
        # soft delete: keep the row, clients show a tombstone
        msg.deleted_at = datetime.now(timezone.utc)
        msg.deleted_by = admin.id
        db.commit()
        await chat.broadcast_deleted(msg.conversation_id, msg.id, msg.seq)
    return ok({"id": msg.id, "deleted": True})