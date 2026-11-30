from tests.conftest import bearer

BASE_MS = 1_764_489_600_000  # 2025-11-30T08:00:00Z


def workout(wid: str = "w-1", started: str = "2026-11-30T08:00:00.000Z", **overrides) -> dict:
    w = {
        "id": wid,
        "title": "Morgonrunda",
        "activityType": "run",
        "startedAt": started,
        "endedAt": "2026-11-30T08:30:00.000Z",
        "durationSeconds": 1800,
        "distanceMeters": 5012.4,
        "avgPaceSecondsPerKm": 359.1,
        "avgSpeedKmh": 10.02,
        "caloriesEstimate": 412,
        "elevationGainMeters": 26,
        "avgHeartRate": 148,
        "maxHeartRate": 171,
        "avgCadence": 172,
        "notes": "Lätt och fint",
        "plannedSessionId": "ps-9",
        "roburformaSyncedAt": "2026-11-30T08:31:00.000Z",
        "route": [
            {"latitude": 59.3301, "longitude": 18.1201, "altitude": 10.5, "accuracy": 4, "speed": 2.9,
             "timestamp": BASE_MS, "segmentStart": True, "heartRate": 120, "cadence": 168},
            {"latitude": 59.3302, "longitude": 18.1203, "altitude": None, "accuracy": None, "speed": None,
             "timestamp": BASE_MS + 1000, "segmentStart": None, "heartRate": None, "cadence": None},
        ],
        "splits": [{"kilometer": 1, "durationSeconds": 355, "paceSecondsPerKm": 355}],
    }
    w.update(overrides)
    return w


def test_put_then_get_roundtrip(client):
    w = workout()
    res = client.put("/v1/workouts/w-1", json=w, headers=bearer("hck_a"))
    assert res.status_code == 200
    got = client.get("/v1/workouts/w-1", headers=bearer("hck_a")).json()
    assert got == {**w, "route": [{**w["route"][0]}, {**w["route"][1], "segmentStart": False}]}


def test_put_twice_replaces_not_duplicates(client):
    client.put("/v1/workouts/w-1", json=workout(), headers=bearer("hck_a"))
    shorter = workout(title="Ändrad", route=workout()["route"][:1], splits=[])
    client.put("/v1/workouts/w-1", json=shorter, headers=bearer("hck_a"))
    got = client.get("/v1/workouts/w-1", headers=bearer("hck_a")).json()
    assert got["title"] == "Ändrad"
    assert len(got["route"]) == 1
    assert got["splits"] == []


def test_empty_route_and_null_pace(client):
    w = workout(distanceMeters=0, avgPaceSecondsPerKm=None, avgHeartRate=None, maxHeartRate=None,
                avgCadence=None, notes=None, plannedSessionId=None, roburformaSyncedAt=None,
                route=[], splits=[])
    assert client.put("/v1/workouts/w-1", json=w, headers=bearer("hck_a")).status_code == 200
    assert client.get("/v1/workouts/w-1", headers=bearer("hck_a")).json() == w


def test_path_and_body_id_must_match(client):
    assert client.put("/v1/workouts/other", json=workout(), headers=bearer("hck_a")).status_code == 422


def test_list_newest_first_without_route(client):
    client.put("/v1/workouts/old", json=workout("old", "2026-11-01T08:00:00.000Z"), headers=bearer("hck_a"))
    client.put("/v1/workouts/new", json=workout("new", "2026-11-29T08:00:00.000Z"), headers=bearer("hck_a"))
    items = client.get("/v1/workouts", headers=bearer("hck_a")).json()
    assert [i["id"] for i in items] == ["new", "old"]
    assert "route" not in items[0] and "splits" not in items[0]


def test_other_user_cannot_read_or_delete(client):
    client.put("/v1/workouts/w-1", json=workout(), headers=bearer("hck_a"))
    assert client.get("/v1/workouts/w-1", headers=bearer("hck_b")).status_code == 404
    assert client.delete("/v1/workouts/w-1", headers=bearer("hck_b")).status_code == 404
    assert client.get("/v1/workouts", headers=bearer("hck_b")).json() == []
    assert client.put("/v1/workouts/w-1", json=workout(), headers=bearer("hck_b")).status_code == 404
    assert client.get("/v1/workouts/w-1", headers=bearer("hck_a")).status_code == 200


def test_delete_removes_workout_and_route(client):
    client.put("/v1/workouts/w-1", json=workout(), headers=bearer("hck_a"))
    assert client.delete("/v1/workouts/w-1", headers=bearer("hck_a")).status_code == 204
    assert client.get("/v1/workouts/w-1", headers=bearer("hck_a")).status_code == 404
    assert client.delete("/v1/workouts/w-1", headers=bearer("hck_a")).status_code == 404
