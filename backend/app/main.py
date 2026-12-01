import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from . import models  # noqa: F401  (registers the tables)
from .db import Base, engine
from .errors import install_handlers
from .routers import admin, auth, channels, health, messages, ws

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("chat")


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        Base.metadata.create_all(engine)
    except Exception:
        # Start anyway so /health can report db_reachable=false (useful for the
        # break-and-fix part).
        log.exception("could not create tables (database unreachable?)")
    yield


app = FastAPI(
    title="Chat API",
    version="1.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
install_handlers(app)

for module in (health, auth, channels, messages, admin, ws):
    app.include_router(module.router, prefix="/api/v1")