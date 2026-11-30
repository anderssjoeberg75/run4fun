"""Workout endpoints: list, get, create-or-replace and delete the caller's workouts."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response

from .auth import current_user, writing_user
from .db import get_conn
from .models import GeoPointModel, SplitModel, WorkoutModel, WorkoutSummary

router = APIRouter(prefix="/v1/workouts")

# (JSON field via model attribute, DB column)
_SUMMARY_COLUMNS = [
    "id", "title", "activity_type", "started_at", "ended_at", "duration_seconds",
    "distance_meters", "avg_pace_seconds_per_km", "avg_speed_kmh", "calories_estimate",
    "elevation_gain_meters", "avg_heart_rate", "max_heart_rate", "avg_cadence", "notes",
    "planned_session_id", "roburforma_synced_at",
]
_TIME_COLUMNS = {"started_at", "ended_at", "roburforma_synced_at"}


def _to_db_time(iso: str | None) -> datetime | None:
    """ISO 8601 (the app sends toISOString(), always UTC) → naive UTC datetime for DATETIME(3)."""
    if iso is None:
        return None
    dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _to_iso(dt: datetime | None) -> str | None:
    """Same shape as JavaScript's toISOString(): 2026-11-30T08:00:00.000Z."""
    if dt is None:
        return None
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def _from_ms(ms: int) -> datetime:
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).replace(tzinfo=None)


def _to_ms(dt: datetime) -> int:
    return round(dt.replace(tzinfo=timezone.utc).timestamp() * 1000)


def _summary(row: dict) -> WorkoutSummary:
    values = {c: (_to_iso(row[c]) if c in _TIME_COLUMNS else row[c]) for c in _SUMMARY_COLUMNS}
    return WorkoutSummary(**values)


def _owned(cur, user_id: int, workout_id: str) -> dict | None:
    cur.execute(
        f"SELECT {', '.join(_SUMMARY_COLUMNS)} FROM workouts WHERE id = %s AND user_id = %s",
        (workout_id, user_id),
    )
    return cur.fetchone()


@router.get("", response_model=list[WorkoutSummary], response_model_by_alias=True)
def list_workouts(user_id: int = Depends(current_user), conn=Depends(get_conn)):
    with conn.cursor() as cur:
        cur.execute(
            f"SELECT {', '.join(_SUMMARY_COLUMNS)} FROM workouts WHERE user_id = %s "
            "ORDER BY started_at DESC",
            (user_id,),
        )
        return [_summary(r) for r in cur.fetchall()]


@router.get("/{workout_id}", response_model=WorkoutModel, response_model_by_alias=True)
def get_workout(workout_id: str, user_id: int = Depends(current_user), conn=Depends(get_conn)):
    with conn.cursor() as cur:
        row = _owned(cur, user_id, workout_id)
        if not row:
            raise HTTPException(status_code=404, detail="Passet finns inte.")
        cur.execute(
            "SELECT latitude, longitude, altitude, accuracy, speed, recorded_at, segment_start, "
            "heart_rate, cadence FROM workout_points WHERE workout_id = %s ORDER BY seq",
            (workout_id,),
        )
        route = [
            GeoPointModel(
                latitude=p["latitude"], longitude=p["longitude"], altitude=p["altitude"],
                accuracy=p["accuracy"], speed=p["speed"], timestamp=_to_ms(p["recorded_at"]),
                segment_start=bool(p["segment_start"]), heart_rate=p["heart_rate"],
                cadence=p["cadence"],
            )
            for p in cur.fetchall()
        ]
        cur.execute(
            "SELECT kilometer, duration_seconds, pace_seconds_per_km FROM workout_splits "
            "WHERE workout_id = %s ORDER BY kilometer",
            (workout_id,),
        )
        splits = [SplitModel(**s) for s in cur.fetchall()]
    return WorkoutModel(**_summary(row).model_dump(), route=route, splits=splits)


@router.put("/{workout_id}", response_model=WorkoutModel, response_model_by_alias=True)
def put_workout(
    workout_id: str,
    body: WorkoutModel,
    user_id: int = Depends(writing_user),
    conn=Depends(get_conn),
):
    if body.id != workout_id:
        raise HTTPException(status_code=422, detail="Passets id matchar inte adressen.")
    data = body.model_dump()
    with conn.cursor() as cur:
        # Lock the row (or the gap where it would go) so the ownership check and the write
        # below happen as one step even if another user uploads the same id at the same time.
        cur.execute("SELECT user_id FROM workouts WHERE id = %s FOR UPDATE", (workout_id,))
        existing = cur.fetchone()
        if existing and existing["user_id"] != user_id:
            # Another user's id: behave as if it does not exist, and do not overwrite it.
            conn.rollback()
            raise HTTPException(status_code=404, detail="Passet finns inte.")
        values = [
            _to_db_time(data[c]) if c in _TIME_COLUMNS else data[c] for c in _SUMMARY_COLUMNS
        ]
        cols = ", ".join(["user_id", *_SUMMARY_COLUMNS])
        # Only the owner's upload may change an existing row.
        updates = ", ".join(
            f"{c} = IF(user_id = VALUES(user_id), VALUES({c}), {c})"
            for c in _SUMMARY_COLUMNS
            if c != "id"
        )
        cur.execute(
            f"INSERT INTO workouts ({cols}) VALUES ({', '.join(['%s'] * (len(_SUMMARY_COLUMNS) + 1))}) "
            f"ON DUPLICATE KEY UPDATE {updates}",
            (user_id, *values),
        )
        cur.execute("SELECT user_id FROM workouts WHERE id = %s", (workout_id,))
        owner = cur.fetchone()
        if not owner or owner["user_id"] != user_id:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Passet finns inte.")
        # Replace route and splits so a retried or edited upload never duplicates them.
        cur.execute("DELETE FROM workout_points WHERE workout_id = %s", (workout_id,))
        cur.execute("DELETE FROM workout_splits WHERE workout_id = %s", (workout_id,))
        if body.route:
            cur.executemany(
                "INSERT INTO workout_points (workout_id, seq, latitude, longitude, altitude, "
                "accuracy, speed, recorded_at, segment_start, heart_rate, cadence) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                [
                    (workout_id, i, p.latitude, p.longitude, p.altitude, p.accuracy, p.speed,
                     _from_ms(p.timestamp), bool(p.segment_start), p.heart_rate, p.cadence)
                    for i, p in enumerate(body.route)
                ],
            )
        if body.splits:
            cur.executemany(
                "INSERT INTO workout_splits (workout_id, kilometer, duration_seconds, "
                "pace_seconds_per_km) VALUES (%s, %s, %s, %s)",
                [(workout_id, s.kilometer, s.duration_seconds, s.pace_seconds_per_km)
                 for s in body.splits],
            )
    conn.commit()
    return body


@router.delete("/{workout_id}", status_code=204)
def delete_workout(workout_id: str, user_id: int = Depends(writing_user), conn=Depends(get_conn)):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM workouts WHERE id = %s AND user_id = %s", (workout_id, user_id))
        deleted = cur.rowcount
    conn.commit()
    if not deleted:
        raise HTTPException(status_code=404, detail="Passet finns inte.")
    return Response(status_code=204)
