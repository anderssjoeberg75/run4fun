import httpx

from run4fun_api import auth
from tests.conftest import bearer


def test_health_ok(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_missing_or_bad_key_is_401(client):
    assert client.get("/v1/settings").status_code == 401
    assert client.get("/v1/settings", headers={"Authorization": "Basic x"}).status_code == 401
    assert client.get("/v1/settings", headers=bearer("hck_bad")).status_code == 401


def test_read_only_key_can_read_but_not_write(client):
    assert client.get("/v1/settings", headers=bearer("hck_ro")).status_code == 200
    assert client.get("/v1/workouts", headers=bearer("hck_ro")).status_code == 200
    assert client.put("/v1/settings", json={}, headers=bearer("hck_ro")).status_code == 403
    assert client.put("/v1/workouts/w-1", json={}, headers=bearer("hck_ro")).status_code == 403
    assert client.delete("/v1/workouts/w-1", headers=bearer("hck_ro")).status_code == 403


def test_roburforma_down_is_503(client):
    assert client.get("/v1/settings", headers=bearer("hck_down")).status_code == 503


def test_db_down_is_503(client, monkeypatch):
    monkeypatch.setenv("RUN4FUN_DB_HOST", "127.0.0.1")
    monkeypatch.setenv("RUN4FUN_DB_PORT", "1")
    res = client.get("/v1/settings", headers=bearer("hck_a"))
    assert res.status_code == 503
    assert "Traceback" not in res.text


def test_verify_key_asks_roburforma_and_caches_for_five_minutes(monkeypatch):
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.headers["Authorization"])
        if request.headers["Authorization"] == "Bearer hck_ok":
            return httpx.Response(200, json={"status": "ok", "user_id": 42, "scopes": ["read"]})
        return httpx.Response(401, json={"detail": "invalid"})

    monkeypatch.setattr(auth, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    now = [1000.0]
    monkeypatch.setattr(auth, "_now", lambda: now[0])
    auth.clear_cache()

    expected = auth.Identity("42", frozenset({"read"}))
    assert auth.verify_key("hck_ok") == expected
    assert auth.verify_key("hck_ok") == expected
    assert len(calls) == 1
    now[0] += 301
    assert auth.verify_key("hck_ok") == expected
    assert len(calls) == 2
    assert auth.verify_key("hck_nope") is None


def test_verify_key_unreachable_roburforma_raises_unavailable(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    monkeypatch.setattr(auth, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    auth.clear_cache()
    try:
        auth.verify_key("hck_x")
    except auth.RoburformaUnavailable:
        return
    raise AssertionError("expected RoburformaUnavailable")
