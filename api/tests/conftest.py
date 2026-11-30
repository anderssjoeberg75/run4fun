"""Test setup: run against the run4fun_test database with RoburformaAI faked."""

import os
from pathlib import Path

import pytest


def _load_repo_env() -> None:
    """Reads RUN4FUN_DB_* from the repo's .env (gitignored) and points tests at run4fun_test."""
    env_file = Path(__file__).resolve().parents[2] / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("RUN4FUN_DB_") and "=" in line:
                key, value = line.split("=", 1)
                os.environ.setdefault(key, value.strip())
    os.environ["RUN4FUN_DB_NAME"] = "run4fun_test"
    # db.andrix.se resolves to the public address where 3306 is closed; inside the LAN the
    # database is reached on ext-db's own address.
    os.environ["RUN4FUN_DB_HOST"] = os.environ.get("RUN4FUN_TEST_DB_HOST", "192.168.101.106")


_load_repo_env()

from fastapi.testclient import TestClient  # noqa: E402

from run4fun_api import auth, db  # noqa: E402
from run4fun_api.main import app  # noqa: E402

FAKE_KEYS = {
    "hck_a": auth.Identity("u-a", frozenset({"read", "write"})),
    "hck_b": auth.Identity("u-b", frozenset({"read", "write"})),
    "hck_ro": auth.Identity("u-ro", frozenset({"read"})),
}


def fake_verifier(key: str):
    if key == "hck_down":
        raise auth.RoburformaUnavailable()
    return FAKE_KEYS.get(key)


@pytest.fixture(autouse=True)
def clean_db():
    conn = db.connect()
    try:
        with conn.cursor() as cur:
            cur.execute("SET FOREIGN_KEY_CHECKS = 0")
            for table in ("workout_splits", "workout_points", "workouts", "settings", "users"):
                cur.execute(f"TRUNCATE TABLE {table}")
            cur.execute("SET FOREIGN_KEY_CHECKS = 1")
        conn.commit()
    finally:
        conn.close()
    yield


@pytest.fixture
def client():
    app.dependency_overrides[auth.get_verifier] = lambda: fake_verifier
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def bearer(key: str) -> dict:
    return {"Authorization": f"Bearer {key}"}
