"""Run4fun API: workouts and settings for the Run4fun app, stored in MariaDB."""

import json
import logging

import pymysql
from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse

from .auth import current_user, writing_user
from .db import connect, get_conn
from .models import AppSettingsModel
from .workouts import router as workouts_router

logger = logging.getLogger("run4fun_api")

app = FastAPI(title="Run4fun API", version="0.1.0", docs_url=None, redoc_url=None)
app.include_router(workouts_router)


@app.exception_handler(pymysql.err.OperationalError)
async def database_unavailable(_request: Request, exc: pymysql.err.OperationalError):
    logger.warning("Database unavailable: %s", exc.args[0] if exc.args else type(exc).__name__)
    return JSONResponse(status_code=503, content={"detail": "Databasen svarar inte just nu."})


@app.get("/health")
def health():
    conn = connect()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT 1")
    finally:
        conn.close()
    return {"status": "ok"}


_SETTINGS_COLUMNS = {
    "weight_kg": "weight_kg",
    "units": "units",
    "weekly_goal_km": "weekly_goal_km",
    "voice_coach": "voice_coach",
    "auto_pause": "auto_pause",
    "keep_awake": "keep_awake",
    "haptics": "haptics",
    "theme": "theme",
    "age": "age",
    "max_heart_rate": "max_heart_rate",
    "resting_heart_rate": "resting_heart_rate",
    "roburforma_heart_rate": "roburforma_heart_rate",
    "heart_rate_device": "heart_rate_device",
    "glasses_device": "glasses_device",
}
_JSON_SETTINGS = {"roburforma_heart_rate", "heart_rate_device", "glasses_device"}
_BOOL_SETTINGS = {"voice_coach", "auto_pause", "keep_awake", "haptics"}


@app.get("/v1/settings", response_model=AppSettingsModel, response_model_by_alias=True)
def get_settings(user_id: int = Depends(current_user), conn=Depends(get_conn)):
    with conn.cursor() as cur:
        cur.execute(f"SELECT {', '.join(_SETTINGS_COLUMNS)} FROM settings WHERE user_id = %s", (user_id,))
        row = cur.fetchone()
    if not row:
        return AppSettingsModel()
    values = {}
    for field in _SETTINGS_COLUMNS:
        value = row[field]
        if field in _JSON_SETTINGS and value is not None:
            value = json.loads(value)
        elif field in _BOOL_SETTINGS:
            value = bool(value)
        elif field in ("weight_kg", "weekly_goal_km"):
            value = float(value)
        values[field] = value
    return AppSettingsModel(**values)


@app.put("/v1/settings", response_model=AppSettingsModel, response_model_by_alias=True)
def put_settings(
    body: AppSettingsModel, user_id: int = Depends(writing_user), conn=Depends(get_conn)
):
    data = body.model_dump()
    values = [
        json.dumps(data[f]) if f in _JSON_SETTINGS and data[f] is not None else data[f]
        for f in _SETTINGS_COLUMNS
    ]
    cols = ", ".join(_SETTINGS_COLUMNS)
    placeholders = ", ".join(["%s"] * len(_SETTINGS_COLUMNS))
    updates = ", ".join(f"{c} = VALUES({c})" for c in _SETTINGS_COLUMNS)
    with conn.cursor() as cur:
        cur.execute(
            f"INSERT INTO settings (user_id, {cols}) VALUES (%s, {placeholders}) "
            f"ON DUPLICATE KEY UPDATE {updates}",
            (user_id, *values),
        )
    conn.commit()
    return body
