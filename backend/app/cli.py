"""Usage: ADMIN_USERNAME=admin ADMIN_PASSWORD='<ADMIN_PASSWORD>' python -m
app.cli create-admin"""

import os
import sys

from sqlalchemy import func, select

from .db import Base, SessionLocal, engine
from .models import User
from .schemas import RegisterIn
from .security import hash_password


def create_admin() -> None:
    username = os.environ["ADMIN_USERNAME"]
    password = os.environ["ADMIN_PASSWORD"]
    RegisterIn(username=username, password=password)  # reuse the validation rules

    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        user = db.scalar(
            select(User).where(func.lower(User.username) == username.lower())
        )
        if user is None:
            user = User(
                username=username,
                password_hash=hash_password(password),
                role="admin",
            )
            db.add(user)
        else:
            user.role = "admin"
            user.password_hash = hash_password(password)
        db.commit()
        print(f"admin ready: {user.username}")


if __name__ == "__main__":
    if len(sys.argv) == 2 and sys.argv[1] == "create-admin":
        create_admin()
    else:
        print("usage: python -m app.cli create-admin")
        sys.exit(2)