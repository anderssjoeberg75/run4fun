"""Configuration from environment variables (set by /etc/run4fun/api.env in production)."""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    db_host: str
    db_port: int
    db_name: str
    db_user: str
    db_password: str
    roburforma_status_url: str


def get_settings() -> Settings:
    # Read on every call so tests (and a restart) pick up changes without import-time state.
    return Settings(
        db_host=os.environ.get("RUN4FUN_DB_HOST", "db.andrix.se"),
        db_port=int(os.environ.get("RUN4FUN_DB_PORT", "3306")),
        db_name=os.environ.get("RUN4FUN_DB_NAME", "run4fun"),
        db_user=os.environ.get("RUN4FUN_DB_USER", "run4fun"),
        db_password=os.environ.get("RUN4FUN_DB_PASSWORD", ""),
        roburforma_status_url=os.environ.get(
            "ROBURFORMA_STATUS_URL", "http://127.0.0.1:8001/api/v1/external/status"
        ),
    )
