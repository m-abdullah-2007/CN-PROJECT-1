from sqlalchemy import create_engine
from sqlalchemy.engine import URL
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from .config import settings

if settings.DATABASE_URL:
    _url = settings.DATABASE_URL
else:
    _url = URL.create(
        "postgresql+psycopg",
        username=settings.DB_USER,
        password=settings.DB_PASSWORD,
        host=settings.DB_HOST,
        # 127.0.0.1 over TCP (not "localhost",
        # which can use a Unix socket)
        port=settings.DB_PORT,
        database=settings.DB_NAME,
    )

_is_sqlite = str(settings.DATABASE_URL or "").startswith("sqlite")

engine = create_engine(
    _url,
    pool_pre_ping=True,
    connect_args={"check_same_thread": False} if _is_sqlite else {},
)

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    expire_on_commit=False,
)

class Base(DeclarativeBase):
    pass

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def with_db(fn, *args, **kwargs):
    """Run fn(db, ...) in its own short-lived session (used from async code via run_in_threadpool)."""
    db = SessionLocal()
    try:
        return fn(db, *args, **kwargs)
    finally:
        db.close()