"""请求计时和接口：写下来的只有接口的样子；页面只有管理员能看。"""

from __future__ import annotations

from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient
import pytest
from starlette.responses import StreamingResponse
from starlette.websockets import WebSocket

from deeptutor.services.server_load.requests import RequestMeter, RequestMeterMiddleware
from deeptutor.services.server_load.store import Incident, LoadStore, store_path


@pytest.fixture
def metered():
    meter = RequestMeter()
    router = APIRouter()
    seen = []

    @router.get("/parent/{token}")
    def parent(token: str):
        return {"ok": True}

    @router.get("/stream")
    def stream():
        def words():
            seen.append(meter.waiting())
            yield b"a"

        return StreamingResponse(words())

    @router.get("/broken")
    def broken():
        raise RuntimeError("boom")

    @router.websocket("/ws")
    async def ws(socket: WebSocket):
        await socket.accept()
        seen.append(meter.sockets)
        await socket.close()

    app = FastAPI()
    app.include_router(router, prefix="/api")
    app.add_middleware(RequestMeterMiddleware, meter=meter)
    return TestClient(app, raise_server_exceptions=False), meter, seen


def test_only_the_shape_of_the_route_is_kept(metered):
    client, meter, _seen = metered
    client.get("/api/parent/very-secret-token?key=also-secret")
    taken = meter.take()
    assert taken.requests == 1 and taken.slowest
    assert taken.slowest.route == "GET /api/parent/{token}"
    client.get("/nowhere/secret")
    taken = meter.take()
    assert taken.slowest and taken.slowest.route == "GET ?"
    assert meter.take().requests == 0  # 取走就清零


def test_a_request_is_over_once_the_answer_starts_or_breaks(metered):
    client, meter, seen = metered
    client.get("/api/stream")
    assert seen == [[]]  # 出字期间已经不算在等
    client.get("/api/broken")
    client.get("/health/live")  # 探活的不算
    assert meter.take().requests == 2 and meter.waiting() == []
    with client.websocket_connect("/api/ws"):
        pass
    assert seen[-1] == 1 and meter.take().sockets == 0


def test_the_whole_app_meters_its_own_routes():
    """中间件在路由外面、路由是后来才认出来的：真的应用上也写得出接口的样子。"""
    from deeptutor.api.main import app
    from deeptutor.services.server_load.requests import request_meter

    # CORS 必须在最外层（test_security_guard.py 守着），计时紧挨着它，别的检查花的时间都算得进来。
    assert [one.cls.__name__ for one in app.user_middleware[:2]] == [
        "CORSMiddleware",
        RequestMeterMiddleware.__name__,
    ]
    request_meter.take()
    TestClient(app, raise_server_exceptions=False).get("/api/parent-view/not-a-real-token")
    taken = request_meter.take()
    assert taken.slowest and taken.slowest.route == "GET /api/parent-view/{token}"


@pytest.fixture
def server_client(monkeypatch):
    from deeptutor.api.routers import server_load
    from deeptutor.api.routers.auth import require_admin

    app = FastAPI()
    app.include_router(server_load.router, prefix="/api/server-load")
    app.dependency_overrides[require_admin] = lambda: None
    ledger = type("Ledger", (), {"turn_log": lambda self, since: []})()
    monkeypatch.setattr("deeptutor.services.plans.store.get_plan_store", lambda: ledger)
    return TestClient(app), app


def test_the_page_can_read_everything_it_asks_for(server_client):
    import time

    client, _app = server_client
    now = time.time()
    LoadStore(store_path()).save(
        Incident("restart", "w", now - 60, now - 50, 10.0, {"clean": True, "killed": None})
    )
    load = client.get("/api/server-load", params={"range": "hour"}).json()
    [incident] = load["incidents"]
    assert client.get(f"/api/server-load/incidents/{incident['id']}").json()["text"]
    missing = client.get("/api/server-load/incidents/999")
    assert missing.status_code == 404
    assert missing.json()["detail"]["error_code"] == "incident_missing"
    moment = client.get(
        "/api/server-load/moment", params={"at": "2026-12-25T00:00:00Z", "seconds": 60}
    )
    assert moment.json()["sample"] is None
    exported = client.get(
        "/api/server-load/export", params={"range": "day", "until": "2026-12-25T00:00:00+08:00"}
    )
    assert exported.content[:2] == b"PK" and exported.headers["cache-control"] == "no-store"
    for bad in ({"range": "year"}, {"until": "yesterday"}):
        assert client.get("/api/server-load", params=bad).status_code == 422
    for bad in ({"seconds": 60}, {"at": "2026-12-25T00:00:00Z", "seconds": -1}):
        assert client.get("/api/server-load/moment", params=bad).status_code == 422


def test_every_route_is_for_administrators_only():
    from deeptutor.api.routers import server_load
    from deeptutor.api.routers.auth import require_admin

    assert len(server_load.router.routes) == 4
    for route in server_load.router.routes:
        assert require_admin in {found.call for found in route.dependant.dependencies}, route.path
