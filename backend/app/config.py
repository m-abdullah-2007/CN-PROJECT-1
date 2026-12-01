import os

def _require(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value

def _bool(name: str, default: bool) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in ("1", "true","yes", "on")

class Settings:
    def __init__(self) -> None:
    # Optional override for local development only, e.g. sqlite:///./dev.db
        self.DATABASE_URL = os.environ.get("DATABASE_URL")
        self.DB_HOST = os.environ.get("DB_HOST", "127.0.0.1")
        self.DB_PORT = int(os.environ.get("DB_PORT", "5432"))
        self.DB_NAME = os.environ.get("DB_NAME", "chatdb")
        self.DB_USER = os.environ.get("DB_USER", "chat_app")
        self.DB_PASSWORD = os.environ.get("DB_PASSWORD", "")
        self.JWT_SECRET = _require("JWT_SECRET")
        self.ENC_KEY = _require("ENC_KEY")
        self.JWT_TTL_SECONDS = int(os.environ.get("JWT_TTL_SECONDS", "1800"))
        self.COOKIE_SECURE = _bool("COOKIE_SECURE", True)
    # false ONLY for local http development
        self.API_BIND_IP = os.environ.get("API_BIND_IP", "unknown")
        self.ALLOWED_ORIGIN_HOSTS = [h.strip() for h in os.environ.get("ALLOWED_ORIGIN_HOSTS","").split(",") if h.strip()]

settings = Settings()