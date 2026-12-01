from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import COOKIE, current_user
from ..errors import ApiError, ok
from ..models import User
from ..schemas import LoginIn, PasswordChangeIn, RegisterIn
from ..security import hash_password, make_token, verify_password

router = APIRouter(tags=["auth"])

_DUMMY_HASH = hash_password("not-a-real-password")
# used so unknown users cost the same time as wrong passwords


def _set_cookie(response: Response, user: User) -> None:
    token, ttl = make_token(user.id, user.role)
    response.set_cookie(
        COOKIE,
        token,
        max_age=ttl,
        path="/",
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="strict",
    )


def _user_json(u: User) -> dict:
    return {"id": u.id, "username": u.username, "role": u.role}


@router.post("/auth/register", status_code=201)
def register(payload: RegisterIn, db: Session = Depends(get_db)):
    exists = db.scalar(
        select(User).where(func.lower(User.username) == payload.username.lower())
    )
    if exists:
        raise ApiError(400, "username_taken", "Username already taken")
    user = User(
        username=payload.username,
        password_hash=hash_password(payload.password),
        role="user",
    )
    db.add(user)
    db.commit()
    return ok(_user_json(user))


@router.post("/auth/login")
def login(payload: LoginIn, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(
        select(User).where(func.lower(User.username) == payload.username.lower())
    )
    if user is None:
        verify_password(_DUMMY_HASH, payload.password)
        raise ApiError(
            401, "invalid_credentials", "Invalid username or password"
        )
    if not verify_password(user.password_hash, payload.password):
        raise ApiError(
            401, "invalid_credentials", "Invalid username or password"
        )
    if user.is_banned:
        raise ApiError(403, "banned", "This account is banned")
    _set_cookie(response, user)
    return ok(_user_json(user))


@router.post("/auth/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE, path="/")
    # public and idempotent on purpose
    return ok({"logged_out": True})


@router.get("/auth/me")
def me(user: User = Depends(current_user)):
    return ok(_user_json(user))


@router.put("/auth/password")
def change_password(
    payload: PasswordChangeIn,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(user.password_hash, payload.current_password):
        raise ApiError(400, "wrong_password", "Current password is incorrect")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return ok({"changed": True})


@router.post("/auth/refresh")
def refresh(response: Response, user: User = Depends(current_user)):
    _set_cookie(response, user)
    return ok(_user_json(user))