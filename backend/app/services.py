from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .errors import ApiError
from .models import Conversation, Member, Message, User
from .security import decrypt, encrypt


def load_user(db: Session, user_id: int):
    return db.get(User, user_id)


def conversation_json(c: Conversation) -> dict:
    return {
        "id": c.id,
        "type": c.type,
        "name": c.name,
        "description": c.description,
        "visibility": c.visibility,
        "created_by": c.created_by,
        "last_seq": c.last_seq,
    }


def get_conversation(db: Session, conv_id: int) -> Conversation:
    conv = db.get(Conversation, conv_id)
    if conv is None:
        raise ApiError(404, "not_found", "Conversation not found")
    return conv


def is_member(db: Session, conv_id: int, user_id: int) -> bool:
    return db.get(Member, (conv_id, user_id)) is not None


def require_member(db: Session, conv_id: int, user: User) -> Conversation:
    conv = get_conversation(db, conv_id)
    if not is_member(db, conv_id, user.id):
        raise ApiError(
            403, "forbidden", "You are not a member of this conversation"
        )
    return conv


def member_ids(db: Session, conv_id: int) -> list[int]:
    return list(
        db.scalars(
            select(Member.user_id).where(Member.conversation_id == conv_id)
        )
    )


def serialize_message(m: Message, username: str) -> dict:
    deleted = m.deleted_at is not None
    return {
        "id": m.id,
        "conversation_id": m.conversation_id,
        "seq": m.seq,
        "sender_id": m.sender_id,
        "sender": username,
        "body": None if deleted else decrypt(m.nonce, m.body_enc, m.conversation_id),
        "deleted": deleted,
        "client_msg_id": m.client_msg_id,
        "created_at": m.created_at.isoformat() if m.created_at else None,
    }


def store_message(
    db: Session, conv_id: int, sender: User, body: str, client_msg_id: str
):
    """Returns (message, created). A retry with the same client_msg_id returns
    the stored message."""
    dup = db.scalar(
        select(Message).where(
            Message.sender_id == sender.id,
            Message.client_msg_id == client_msg_id,
        )
    )
    if dup is not None:
        return dup, False

    seq = (
        db.execute(
            update(Conversation)
            .where(Conversation.id == conv_id)
            .values(last_seq=Conversation.last_seq + 1)
            .returning(Conversation.last_seq)
            .execution_options(synchronize_session=False)
        )
        .scalar_one()
    )

    nonce, ciphertext = encrypt(body, conv_id)
    msg = Message(
        conversation_id=conv_id,
        sender_id=sender.id,
        seq=seq,
        body_enc=ciphertext,
        nonce=nonce,
        client_msg_id=client_msg_id,
    )
    db.add(msg)
    db.commit()
    return msg, True


def fetch_messages(
    db: Session, conv_id: int, before=None, limit: int = 50
) -> list[dict]:
    q = (
        select(Message, User.username)
        .join(User, User.id == Message.sender_id)
        .where(Message.conversation_id == conv_id)
    )
    if before is not None:
        q = q.where(Message.seq < before)
    rows = db.execute(q.order_by(Message.seq.desc()).limit(limit)).all()
    return [serialize_message(m, name) for m, name in reversed(rows)]


def mark_delivered(db: Session, conv_id: int, user_id: int, seq: int) -> int:
    m = db.get(Member, (conv_id, user_id))
    if m is None:
        return 0
    if seq > m.last_delivered_seq:
        m.last_delivered_seq = seq
        db.commit()
    return m.last_delivered_seq


def mark_read(db: Session, conv_id: int, user_id: int, seq: int):
    m = db.get(Member, (conv_id, user_id))
    conv = db.get(Conversation, conv_id)
    if m is None or conv is None:
        return None
    seq = max(0, min(int(seq), conv.last_seq))
    changed = False
    if seq > m.last_read_seq:
        m.last_read_seq, changed = seq, True
    if seq > m.last_delivered_seq:
        m.last_delivered_seq, changed = seq, True
    if changed:
        db.commit()
    return m.last_delivered_seq, m.last_read_seq