import re
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

_USERNAME = re.compile(r"^[A-Za-z0-9_]{3,32}$")
_CHANNEL = re.compile(r"^[A-Za-z0-9_\- ]{3,32}$")


class RegisterIn(BaseModel):
    username: str
    password: str = Field(min_length=8, max_length=128)

    @field_validator("username")
    @classmethod
    def _username_ok(cls, v: str) -> str:
        if not _USERNAME.match(v):
            raise ValueError(
                "username must be 3-32 characters: letters, digits or underscore"
            )
        return v


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class PasswordChangeIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ChannelIn(BaseModel):
    name: str
    description: str = Field(default="", max_length=200)
    visibility: Literal["public", "private"] = "public"

    @field_validator("name")
    @classmethod
    def _name_ok(cls, v: str) -> str:
        v = v.strip()
        if not _CHANNEL.match(v):
            raise ValueError(
                "channel name must be 3-32 characters: letters, digits, space, - or _"
            )
        return v


class UsernameIn(BaseModel):
    username: str = Field(min_length=1, max_length=64)


class MessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    client_msg_id: str = Field(min_length=8, max_length=64)

    @field_validator("body")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("message must not be blank")
        return v


class UserPatchIn(BaseModel):
    is_banned: Optional[bool] = None
    role: Optional[Literal["user", "admin"]] = None