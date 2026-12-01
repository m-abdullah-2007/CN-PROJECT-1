import jwt
from fastapi import Depends, Request
from sqlalchemy.orm import Session

from .db import get_db
from .errors import ApiError
from .models import User
from .security import read_token

COOKIE = "access_token"


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(COOKIE)
    if not token:
        raise ApiError(401, "not_authenticated", "Login required")
    try:
        claims = read_token(token)
    except jwt.PyJWTError:
        raise ApiError(401, "invalid_token", "Invalid or expired token")

    user = db.get(User, int(claims["sub"]))
    # role and ban status come from the DB, not from the token
    if user is None:
        raise ApiError(401, "invalid_token", "Unknown user")
    if user.is_banned:
        raise ApiError(403, "banned", "This account is banned")
    return user


def require_admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise ApiError(403, "forbidden", "Admin only")
    return user