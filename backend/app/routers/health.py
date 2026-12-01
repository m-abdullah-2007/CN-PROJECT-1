import socket

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..errors import ok
from ..ws_manager import manager

router = APIRouter(tags=["health"])


@router.get("/health")
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False
    return ok(
        {
            "hostname": socket.gethostname(),
            "ip": settings.API_BIND_IP,
            # NOT gethostbyname(gethostname()): that returns 127.0.1.1 on Ubuntu
            "db_reachable": db_ok,
            "ws_connections": manager.count(),
        }
    )