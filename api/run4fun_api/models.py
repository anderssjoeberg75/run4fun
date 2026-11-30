"""JSON models with the same camelCase field names as the app (src/types/workout.ts)."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class Device(CamelModel):
    id: str
    name: str


class AppSettingsModel(CamelModel):
    weight_kg: float = 75
    units: Literal["km", "mi"] = "km"
    weekly_goal_km: float = 20
    voice_coach: bool = True
    auto_pause: bool = False
    keep_awake: bool = True
    haptics: bool = True
    theme: Literal["system", "dark", "light"] = "system"
    age: int | None = None
    max_heart_rate: int | None = None
    resting_heart_rate: int | None = None
    # HeartRateProfile from RoburformaAI, stored as-is.
    roburforma_heart_rate: dict[str, Any] | None = None
    heart_rate_device: Device | None = None
    glasses_device: Device | None = None


class GeoPointModel(CamelModel):
    latitude: float
    longitude: float
    altitude: float | None = None
    accuracy: float | None = None
    speed: float | None = None
    timestamp: int  # Unix ms
    segment_start: bool | None = None
    heart_rate: int | None = None
    cadence: int | None = None


class SplitModel(CamelModel):
    kilometer: int
    duration_seconds: float
    pace_seconds_per_km: float


class WorkoutSummary(CamelModel):
    id: str
    title: str
    activity_type: Literal["run", "walk", "cycle", "trail"]
    started_at: str  # ISO 8601 UTC
    ended_at: str
    duration_seconds: float
    distance_meters: float
    avg_pace_seconds_per_km: float | None = None
    avg_speed_kmh: float
    calories_estimate: float
    elevation_gain_meters: float = 0
    avg_heart_rate: int | None = None
    max_heart_rate: int | None = None
    avg_cadence: int | None = None
    notes: str | None = None
    planned_session_id: str | None = None
    roburforma_synced_at: str | None = None


class WorkoutModel(WorkoutSummary):
    route: list[GeoPointModel] = []
    splits: list[SplitModel] = []
