from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from .. import chat, services
from ..db import get_db
from ..deps import current_user
from ..errors import ok
from ..models import User
from ..schemas import MessageIn

router = APIRouter(tags=["messages"])


@router.get("/conversations/{conv_id}/messages")
def list_messages(
    conv_id: int,
    before: Optional[int] = Query(default=None, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    services.require_member(db, conv_id, user)
    # bodies are decrypted here
    return ok(services.fetch_messages(db, conv_id, before, limit))


@router.post("/conversations/{conv_id}/messages", status_code=201)
async def post_message(
    conv_id: int,
    payload: MessageIn,
    user: User = Depends(current_user),
):
    msg = await chat.send_message(
        user.id, conv_id, payload.body, payload.client_msg_id
    )
    return ok({"message": msg})