"""MariaDB access: one short-lived connection per request."""

from collections.abc import Iterator

import pymysql
import pymysql.cursors

from .config import get_settings


def connect() -> pymysql.connections.Connection:
    s = get_settings()
    return pymysql.connect(
        host=s.db_host,
        port=s.db_port,
        user=s.db_user,
        password=s.db_password,
        database=s.db_name,
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        autocommit=False,
        connect_timeout=5,
    )


def get_conn() -> Iterator[pymysql.connections.Connection]:
    """FastAPI dependency: a connection that is always closed after the request."""
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()
