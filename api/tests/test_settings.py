from tests.conftest import bearer

DEFAULTS = {
    "weightKg": 75,
    "units": "km",
    "weeklyGoalKm": 20,
    "voiceCoach": True,
    "autoPause": False,
    "keepAwake": True,
    "haptics": True,
    "theme": "system",
    "age": None,
    "maxHeartRate": None,
    "restingHeartRate": None,
    "roburformaHeartRate": None,
    "heartRateDevice": None,
    "glassesDevice": None,
}


def test_settings_default_when_none_saved(client):
    res = client.get("/v1/settings", headers=bearer("hck_a"))
    assert res.status_code == 200
    assert res.json() == DEFAULTS


def test_settings_put_then_get_roundtrip(client):
    saved = {
        **DEFAULTS,
        "weightKg": 68.5,
        "units": "mi",
        "theme": "dark",
        "age": 49,
        "maxHeartRate": 182,
        "restingHeartRate": 48,
        "roburformaHeartRate": {
            "maxHr": 182,
            "restingHr": 48,
            "zones": [{"zone": 1, "bpmLow": 115, "bpmHigh": 128}],
            "source": "roburforma",
            "maxSource": "user",
            "model": "karvonen",
        },
        "heartRateDevice": {"id": "AA:BB", "name": "Polar H10"},
        "glassesDevice": {"id": "CC:DD", "name": "ENGO 2"},
    }
    assert client.put("/v1/settings", json=saved, headers=bearer("hck_a")).status_code == 200
    assert client.get("/v1/settings", headers=bearer("hck_a")).json() == saved


def test_settings_are_per_user(client):
    client.put("/v1/settings", json={**DEFAULTS, "age": 30}, headers=bearer("hck_a"))
    assert client.get("/v1/settings", headers=bearer("hck_b")).json()["age"] is None
