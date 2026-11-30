"""Callers authenticate with their RoburformaAI API key; RoburformaAI says who it belongs to."""

import hashlib
import time
from collections.abc import Callable

import httpx
from fastapi import Depends, Header, HTTPException

from .config import get_settings
from .db import get_conn

CACHE_SECONDS = 300

_client = httpx.Client(timeout=5.0)
_cache: dict[str, tuple[str, float]] = {}


class RoburformaUnavailable(Exception):
    """RoburformaAI could not answer (down, timeout, unexpected status)."""


def _now() -> float:
    return time.monotonic()


def clear_cache() -> None:
    _cache.clear()


def verify_key(key: str) -> str | None:
    """RoburformaAI user id for a valid key, None for an invalid one. Cached for five minutes."""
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
    user_id = res.json().get("user_id")
    if user_id is None:
        raise RoburformaUnavailable()
    _cache[digest] = (str(user_id), _now() + CACHE_SECONDS)
    return str(user_id)


def get_verifier() -> Callable[[str], str | None]:
    """Dependency so tests can replace RoburformaAI."""
    return verify_key


def current_user(
    authorization: str | None = Header(default=None),
    verifier: Callable[[str], str | None] = Depends(get_verifier),
    conn=Depends(get_conn),
) -> int:
    """The caller's local users.id, created the first time a RoburformaAI account is seen."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="RoburformaAI-nyckel saknas.")
    try:
        roburforma_id = verifier(authorization.removeprefix("Bearer ").strip())
    except RoburformaUnavailable:
        raise HTTPException(status_code=503, detail="RoburformaAI svarar inte just nu.")
    if roburforma_id is None:
        raise HTTPException(status_code=401, detail="Ogiltig RoburformaAI-nyckel.")
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO users (roburforma_user_id) VALUES (%s) "
            "ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)",
            (roburforma_id,),
        )
        user_id = cur.lastrowid
    conn.commit()
    return int(user_id)
