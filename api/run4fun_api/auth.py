"""Callers authenticate with their RoburformaAI API key; RoburformaAI says who it belongs to."""

import hashlib
import time
from collections.abc import Callable
from typing import NamedTuple

import httpx
from fastapi import Depends, Header, HTTPException

from .config import get_settings
from .db import get_conn

CACHE_SECONDS = 300

class Identity(NamedTuple):
    """Who a RoburformaAI key belongs to and what it may do ("read", "write")."""

    user_id: str
    scopes: frozenset[str]


_client = httpx.Client(timeout=5.0)
_cache: dict[str, tuple[Identity, float]] = {}


class RoburformaUnavailable(Exception):
    """RoburformaAI could not answer (down, timeout, unexpected status)."""


def _now() -> float:
    return time.monotonic()


def clear_cache() -> None:
    _cache.clear()


def verify_key(key: str) -> Identity | None:
    """Owner and scopes of a valid key, None for an invalid one. Cached for five minutes,
    so a revoked key can keep working here for at most that long."""
    digest = hashlib.sha256(key.encode()).hexdigest()  # never keep the key itself
    hit = _cache.get(digest)
    if hit and hit[1] > _now():
        return hit[0]
    try:
        res = _client.get(
            get_settings().roburforma_status_url, headers={"Authorization": f"Bearer {key}"}
        )
    except httpx.HTTPError as err:
        raise RoburformaUnavailable() from err
    if res.status_code in (401, 403):
        return None
    if res.status_code != 200:
        raise RoburformaUnavailable()
    body = res.json()
    if body.get("user_id") is None:
        raise RoburformaUnavailable()
    identity = Identity(str(body["user_id"]), frozenset(body.get("scopes") or ["read"]))
    _cache[digest] = (identity, _now() + CACHE_SECONDS)
    return identity


def get_verifier() -> Callable[[str], Identity | None]:
    """Dependency so tests can replace RoburformaAI."""
    return verify_key


def _caller(authorization: str | None, verifier: Callable[[str], Identity | None]) -> Identity:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="RoburformaAI-nyckel saknas.")
    try:
        identity = verifier(authorization.removeprefix("Bearer ").strip())
    except RoburformaUnavailable:
        raise HTTPException(status_code=503, detail="RoburformaAI svarar inte just nu.")
    if identity is None:
        raise HTTPException(status_code=401, detail="Ogiltig RoburformaAI-nyckel.")
    return identity


def _local_user_id(conn, roburforma_id: str) -> int:
    """users.id for a RoburformaAI account, created the first time it is seen."""
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO users (roburforma_user_id) VALUES (%s) "
            "ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)",
            (roburforma_id,),
        )
        user_id = cur.lastrowid
    conn.commit()
    return int(user_id)


def current_user(
    authorization: str | None = Header(default=None),
    verifier: Callable[[str], Identity | None] = Depends(get_verifier),
    conn=Depends(get_conn),
) -> int:
    """For reading: any valid key ("read" or "write", as in RoburformaAI)."""
    identity = _caller(authorization, verifier)
    if not identity.scopes & {"read", "write"}:
        raise HTTPException(status_code=403, detail="Nyckeln saknar läsbehörighet.")
    return _local_user_id(conn, identity.user_id)


def writing_user(
    authorization: str | None = Header(default=None),
    verifier: Callable[[str], Identity | None] = Depends(get_verifier),
    conn=Depends(get_conn),
) -> int:
    """For saving and deleting: the key needs the "write" scope."""
    identity = _caller(authorization, verifier)
    if "write" not in identity.scopes:
        raise HTTPException(status_code=403, detail="Nyckeln saknar skrivbehörighet.")
    return _local_user_id(conn, identity.user_id)
