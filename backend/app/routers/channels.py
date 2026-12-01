from fastapi import APIRouter, Depends, Response
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session, aliased

from .. import services
from ..db import get_db
from ..deps import current_user, require_admin
from ..errors import ApiError, ok
from ..models import Conversation, Member, Message, User
from ..schemas import ChannelIn, UsernameIn

router = APIRouter(tags=["channels"])


@router.get("/channels")
def list_channels(
    user: User = Depends(current_user), db: Session = Depends(get_db)
):
    mine = select(Member.conversation_id).where(Member.user_id == user.id)
    rows = db.execute(
        select(Conversation, User.username)
        .join(User, User.id == Conversation.created_by, isouter=True)
        .where(
            Conversation.type == "channel",
            or_(
                Conversation.visibility == "public",
                Conversation.id.in_(mine),
            ),
        )
        .order_by(Conversation.name)
    ).all()
    joined = set(db.scalars(mine))
    counts = dict(
        db.execute(
            select(Member.conversation_id, func.count()).group_by(
                Member.conversation_id
            )
        ).all()
    )
    return ok(
        [
            {
                **services.conversation_json(c),
                "created_by_name": creator,
                "joined": c.id in joined,
                "member_count": counts.get(c.id, 0),
            }
            for c, creator in rows
        ]
    )


@router.post("/channels", status_code=201)
def create_channel(
    payload: ChannelIn,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    dup = db.scalar(
        select(Conversation).where(
            Conversation.type == "channel",
            func.lower(Conversation.name) == payload.name.lower(),
        )
    )
    if dup:
        raise ApiError(
            400, "name_taken", "A channel with this name already exists"
        )
    conv = Conversation(
        type="channel",
        name=payload.name,
        description=payload.description,
        visibility=payload.visibility,
        created_by=user.id,
    )
    db.add(conv)
    db.flush()
    db.add(Member(conversation_id=conv.id, user_id=user.id))
    db.commit()
    return ok(
        {
            **services.conversation_json(conv),
            "created_by_name": user.username,
            "joined": True,
            "member_count": 1,
        }
    )


@router.post("/channels/{channel_id}/join")
def join_channel(
    channel_id: int,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    conv = services.get_conversation(db, channel_id)
    if conv.type != "channel":
        raise ApiError(404, "not_found", "Channel not found")
    if conv.visibility != "public":
        raise ApiError(403, "forbidden", "This channel is private")
    if not services.is_member(db, channel_id, user.id):
        db.add(Member(conversation_id=channel_id, user_id=user.id))
        db.commit()
    return ok({"joined": True})


@router.post("/channels/{channel_id}/members")
def add_member(
    channel_id: int,
    payload: UsernameIn,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    conv = services.get_conversation(db, channel_id)
    if conv.type != "channel":
        raise ApiError(404, "not_found", "Channel not found")
    if conv.created_by != user.id:
        raise ApiError(
            403, "forbidden", "Only the channel creator can add members"
        )
    target = db.scalar(
        select(User).where(func.lower(User.username) == payload.username.lower())
    )
    if target is None:
        raise ApiError(404, "not_found", "User not found")
    if not services.is_member(db, channel_id, target.id):
        db.add(Member(conversation_id=channel_id, user_id=target.id))
        db.commit()
    return ok({"added": target.username})


@router.delete("/channels/{channel_id}")
def delete_channel(
    channel_id: int,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    conv = services.get_conversation(db, channel_id)
    if conv.type != "channel":
        raise ApiError(404, "not_found", "Channel not found")
    db.execute(delete(Message).where(Message.conversation_id == channel_id))
    db.execute(delete(Member).where(Member.conversation_id == channel_id))
    db.delete(conv)
    db.commit()
    return ok({"deleted": channel_id})


@router.get("/conversations")
def my_conversations(
    user: User = Depends(current_user), db: Session = Depends(get_db)
):
    rows = db.execute(
        select(Conversation, Member)
        .join(Member, Member.conversation_id == Conversation.id)
        .where(Member.user_id == user.id)
        .order_by(Conversation.id)
    ).all()
    out = []
    for conv, mem in rows:
        item = {
            **services.conversation_json(conv),
            "last_read_seq": mem.last_read_seq,
            "peer": None,
            "peer_delivered_seq": 0,
            "peer_read_seq": 0,
        }
        if conv.type == "dm":
            peer = db.execute(
                select(
                    User.id,
                    User.username,
                    Member.last_delivered_seq,
                    Member.last_read_seq,
                )
                .join(Member, Member.user_id == User.id)
                .where(
                    Member.conversation_id == conv.id,
                    Member.user_id != user.id,
                )
            ).first()
            if peer:
                item["peer"] = {"id": peer[0], "username": peer[1]}
                item["name"] = peer[1]
                item["peer_delivered_seq"] = peer[2]
                item["peer_read_seq"] = peer[3]
        out.append(item)
    return ok(out)


@router.post("/dms")
def open_dm(
    payload: UsernameIn,
    response: Response,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    target = db.scalar(
        select(User).where(func.lower(User.username) == payload.username.lower())
    )
    if target is None:
        raise ApiError(404, "not_found", "User not found")
    if target.id == user.id:
        raise ApiError(400, "invalid", "You cannot message yourself")

    a, b = aliased(Member), aliased(Member)
    existing = db.scalar(
        select(Conversation)
        .join(a, a.conversation_id == Conversation.id)
        .join(b, b.conversation_id == Conversation.id)
        .where(
            Conversation.type == "dm",
            a.user_id == user.id,
            b.user_id == target.id,
        )
    )
    if existing:
        return ok(
            {**services.conversation_json(existing), "name": target.username}
        )

    conv = Conversation(
        type="dm", name=None, visibility="private", created_by=user.id
    )
    db.add(conv)
    db.flush()
    db.add_all(
        [
            Member(conversation_id=conv.id, user_id=user.id),
            Member(conversation_id=conv.id, user_id=target.id),
        ]
    )
    db.commit()
    response.status_code = 201
    return ok({**services.conversation_json(conv), "name": target.username})