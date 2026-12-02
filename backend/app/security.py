import base64
import os
import time

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .config import settings

_ph = PasswordHasher()
_key = base64.b64decode(settings.ENC_KEY)
if len(_key) != 32:
    raise RuntimeError("ENC_KEY must be 32 random bytes, base64 encoded (AES-256)")

_aes = AESGCM(_key)


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(hashed: str, password: str) -> bool:
    try:
        return _ph.verify(hashed, password)
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def encrypt(plaintext: str, conversation_id: int) -> tuple[bytes, bytes]:
    """AES-256-GCM. Returns (nonce, ciphertext_with_tag). The conversation id
    is authenticated as associated data."""
    nonce = os.urandom(12)  # never reuse a nonce with the same key
    return nonce, _aes.encrypt(
        nonce, plaintext.encode("utf-8"), str(conversation_id).encode()
    )


def decrypt(nonce: bytes, ciphertext: bytes, conversation_id: int) -> str:
    return _aes.decrypt(
        bytes(nonce), bytes(ciphertext), str(conversation_id).encode()
    ).decode("utf-8")


def make_token(user_id: int, role: str) -> tuple[str, int]:
    now = int(time.time())
    ttl = settings.JWT_TTL_SECONDS
    claims = {"sub": str(user_id), "role": role, "iat": now, "exp": now + ttl}
    return jwt.encode(claims, settings.JWT_SECRET, algorithm="HS256"), ttl


def read_token(token: str) -> dict:
    """Raises jwt.PyJWTError if the token is missing, malformed, tampered with
    or expired."""
    return jwt.decode(token, settings.JWT_SECRET, algorithms=["HS256"])