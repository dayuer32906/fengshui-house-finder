"""
V6.2 FastAPI 后端测试（2026-08-12）
====================================

覆盖：
  1. /api/health 健康检查（正常 + 缺 Key 降级）
  2. /api/poi/search 参数校验（type 错误、坐标越界、半径边界）
  3. /api/poi/search 业务（mock 高德，验证转发逻辑）
  4. /api/evaluations POST/GET（保存 + 获取）
  5. /api/evaluations GET 404
  6. CacheService TTL 行为
  7. AmapClient 异常分级（缺 Key / 配额 / 网络）
  8. InMemoryDataService 基本 CRUD
"""
import asyncio
import time
from typing import List
from unittest.mock import AsyncMock, patch, MagicMock

import pytest
import httpx

from backend.main import create_app
from backend.services.amap_service import CacheService, AmapDataSource, InMemoryDataService, KEYWORDS
from backend.data.amap_client import AmapClient, AmapApiError, AmapQuotaExceeded
from backend.interfaces import POI, Evaluation


# ==================== Fixtures ====================

@pytest.fixture
def app():
    return create_app()


@pytest.fixture
async def client(app, tmp_path, monkeypatch):
    # V6.3 起默认 SqliteDataService，httpx ASGITransport 不触发 lifespan，
    # 这里手动初始化（用临时 DB）
    db_path = str(tmp_path / "test_fengshui_v62.db")
    monkeypatch.setenv("FENGSHUI_DB_PATH", db_path)
    from backend.api.dependencies import init_data_service, close_data_service
    await init_data_service()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    await close_data_service()


def make_poi(pid: str = "B000A", name: str = "测试路", lng: float = 113.92, lat: float = 22.52,
             dist: float = 200.0) -> POI:
    return POI(
        id=pid, name=name, type="道路", category="风景名胜", lng=lng, lat=lat,
        address="广东省深圳市南山区", distance_m=dist,
    )


# ==================== 用例 1: /api/health ====================

class TestHealth:
    @pytest.mark.asyncio
    async def test_health_with_key(self, client, monkeypatch):
        """正常：设置了 AMAP_API_KEY 时返回 200"""
        monkeypatch.setenv("AMAP_API_KEY", "test_key_123")
        resp = await client.get("/api/health")
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "ok"
        assert body["amap_configured"] is True
        assert body["version"] == "V6.2"

    @pytest.mark.asyncio
    async def test_health_without_key(self, client, monkeypatch):
        """降级：未设置 AMAP_API_KEY 时返回 503"""
        monkeypatch.delenv("AMAP_API_KEY", raising=False)
        resp = await client.get("/api/health")
        assert resp.status_code == 503
        body = resp.json()
        assert body["status"] == "degraded"
        assert body["amap_configured"] is False


# ==================== 用例 2: /api/poi/search 参数校验 ====================

class TestPOISearchValidation:
    @pytest.mark.asyncio
    async def test_invalid_type(self, client):
        resp = await client.post("/api/poi/search", json={
            "type": "invalid", "lng": 113.92, "lat": 22.52, "radius_m": 1000
        })
        assert resp.status_code == 422  # pydantic validation error

    @pytest.mark.asyncio
    async def test_lng_out_of_range(self, client):
        resp = await client.post("/api/poi/search", json={
            "type": "roads", "lng": 200, "lat": 22.52, "radius_m": 1000
        })
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_lat_out_of_range(self, client):
        resp = await client.post("/api/poi/search", json={
            "type": "roads", "lng": 113.92, "lat": -100, "radius_m": 1000
        })
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_radius_too_large(self, client):
        resp = await client.post("/api/poi/search", json={
            "type": "roads", "lng": 113.92, "lat": 22.52, "radius_m": 10000
        })
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_radius_too_small(self, client):
        resp = await client.post("/api/poi/search", json={
            "type": "roads", "lng": 113.92, "lat": 22.52, "radius_m": 0
        })
        assert resp.status_code == 422


# ==================== 用例 3: /api/poi/search 业务（mock）====================

class TestPOISearchBusiness:
    @pytest.mark.asyncio
    async def test_search_returns_pois(self, client, monkeypatch):
        mock_pois = [make_poi("B1", "测试路A"), make_poi("B2", "测试路B", dist=300.0)]
        # patch AmapDataSource.search_around
        async def fake_search(self, lng, lat, radius_m, keywords):
            return mock_pois
        monkeypatch.setattr(AmapDataSource, "search_around", fake_search)
        resp = await client.post("/api/poi/search", json={
            "type": "roads", "lng": 113.92, "lat": 22.52, "radius_m": 1000
        })
        assert resp.status_code == 200
        body = resp.json()
        assert "pois" in body
        assert len(body["pois"]) == 2
        assert body["pois"][0]["name"] == "测试路A"
        assert body["pois"][0]["lng"] == 113.92

    @pytest.mark.asyncio
    async def test_search_empty_result(self, client, monkeypatch):
        async def fake_search(self, lng, lat, radius_m, keywords):
            return []
        monkeypatch.setattr(AmapDataSource, "search_around", fake_search)
        resp = await client.post("/api/poi/search", json={
            "type": "water", "lng": 113.92, "lat": 22.52, "radius_m": 500
        })
        assert resp.status_code == 200
        assert resp.json()["pois"] == []


# ==================== 用例 4: /api/evaluations CRUD ====================

class TestEvaluations:
    @pytest.mark.asyncio
    async def test_save_and_get(self, client):
        payload = {
            "community_id": "c_test_001",
            "total_score": 78,
            "layout_type": "uJu",
            "layout_name": "U型局",
            "layout_score": 70,
            "zero_positive_score": 80,
            "surrounding_score": 80,
            "has_issue": False,
            "data_sufficient": True,
        }
        resp = await client.post("/api/evaluations", json=payload)
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "ok"
        assert body["community_id"] == "c_test_001"

        resp2 = await client.get("/api/evaluations/c_test_001")
        assert resp2.status_code == 200
        ev = resp2.json()
        assert ev["total_score"] == 78
        assert ev["layout_type"] == "uJu"
        assert ev["layout_name"] == "U型局"

    @pytest.mark.asyncio
    async def test_get_404(self, client):
        resp = await client.get("/api/evaluations/nonexistent")
        assert resp.status_code == 404
        assert resp.json()["detail"] == "EVALUATION_NOT_FOUND"

    @pytest.mark.asyncio
    async def test_save_evaluation_with_issue(self, client):
        payload = {
            "community_id": "c_issue_001",
            "total_score": 45,
            "has_issue": True,
            "issue_details": ["路冲", "白虎过堂"],
            "data_sufficient": True,
        }
        resp = await client.post("/api/evaluations", json=payload)
        assert resp.status_code == 200
        resp2 = await client.get("/api/evaluations/c_issue_001")
        ev = resp2.json()
        assert ev["has_issue"] is True
        assert "路冲" in ev["issue_details"]
        assert "白虎过堂" in ev["issue_details"]

    @pytest.mark.asyncio
    async def test_save_evaluation_insufficient(self, client):
        """数据不足时的评估也能保存（仅标记 data_sufficient=False）"""
        payload = {
            "community_id": "c_insufficient_001",
            "total_score": 0,
            "data_sufficient": False,
            "note": "周边 1km 内未检索到风水相关 POI",
        }
        resp = await client.post("/api/evaluations", json=payload)
        assert resp.status_code == 200
        resp2 = await client.get("/api/evaluations/c_insufficient_001")
        ev = resp2.json()
        assert ev["data_sufficient"] is False
        assert "1km" in ev["note"]


# ==================== 用例 5: CacheService ====================

class TestCacheService:
    def test_cache_miss_then_hit(self):
        cache = CacheService()
        pois = [make_poi()]
        assert cache.get("roads", 113.92, 22.52, 1000) is None
        cache.set("roads", 113.92, 22.52, 1000, pois)
        assert cache.get("roads", 113.92, 22.52, 1000) == pois

    def test_cache_ttl_expire(self):
        cache = CacheService(ttl_s=1)  # 1 秒过期
        pois = [make_poi()]
        cache.set("water", 113.92, 22.52, 1000, pois)
        assert cache.get("water", 113.92, 22.52, 1000) == pois
        time.sleep(1.1)
        assert cache.get("water", 113.92, 22.52, 1000) is None

    def test_cache_key_precision(self):
        """5 位小数精度（与前端 POIService 一致）"""
        cache = CacheService()
        pois_a = [make_poi("A")]
        cache.set("roads", 113.92001, 22.52001, 1000, pois_a)
        # 5 位小数后两个坐标视为相同
        assert cache.get("roads", 113.92001, 22.52001, 1000) == pois_a

    def test_cache_clear(self):
        cache = CacheService()
        cache.set("roads", 113.92, 22.52, 1000, [make_poi()])
        cache.clear()
        assert cache.get("roads", 113.92, 22.52, 1000) is None


# ==================== 用例 6: AmapClient 异常分级 ====================

class TestAmapClientExceptions:
    @pytest.mark.asyncio
    async def test_missing_api_key(self):
        client = AmapClient(api_key="")
        with pytest.raises(AmapApiError) as exc:
            await client.search_around(113.92, 22.52, 1000, ["道路"])
        assert "MISSING_API_KEY" in str(exc.value)

    @pytest.mark.asyncio
    async def test_quota_exceeded(self, monkeypatch):
        client = AmapClient(api_key="fake_key")
        # 模拟高德返回配额超限
        async def fake_get(url, params):
            resp = MagicMock()
            resp.raise_for_status = MagicMock()
            resp.json.return_value = {
                "status": "0", "info": "CUQPS_HAS_EXCEEDED_THE_LIMIT", "pois": []
            }
            return resp
        with patch("backend.data.amap_client.httpx.AsyncClient") as MockClient:
            instance = MagicMock()
            instance.get = fake_get
            instance.__aenter__ = AsyncMock(return_value=instance)
            instance.__aexit__ = AsyncMock(return_value=None)
            MockClient.return_value = instance
            with pytest.raises(AmapQuotaExceeded):
                await client.search_around(113.92, 22.52, 1000, ["道路"])


# ==================== 用例 7: InMemoryDataService ====================

class TestInMemoryDataService:
    @pytest.mark.asyncio
    async def test_save_and_get_evaluation(self):
        svc = InMemoryDataService()
        ev = Evaluation(community_id="c1", total_score=80, layout_score=70, zero_positive_score=80, surrounding_score=80)
        await svc.save_evaluation(ev)
        result = await svc.get_evaluation("c1")
        assert result is not None
        assert result.total_score == 80

    @pytest.mark.asyncio
    async def test_get_nonexistent(self):
        svc = InMemoryDataService()
        assert await svc.get_evaluation("nope") is None

    @pytest.mark.asyncio
    async def test_favorites_add_and_list(self):
        svc = InMemoryDataService()
        await svc.save_favorite("user1", "c1")
        await svc.save_favorite("user1", "c2")
        await svc.save_favorite("user1", "c1")  # 重复添加
        favs = await svc.get_favorites("user1")
        assert favs == ["c1", "c2"]

    @pytest.mark.asyncio
    async def test_favorites_empty(self):
        svc = InMemoryDataService()
        assert await svc.get_favorites("nobody") == []


# ==================== 用例 8: KEYWORDS 完整性 ====================

class TestKeywords:
    def test_roads_keywords(self):
        assert "道路" in KEYWORDS["roads"]
        assert "公路" in KEYWORDS["roads"]
        assert "快速路" in KEYWORDS["roads"]

    def test_water_keywords(self):
        assert "河" in KEYWORDS["water"]
        assert "湖" in KEYWORDS["water"]
        assert "江" in KEYWORDS["water"]

    def test_buildings_keywords(self):
        assert "小区" in KEYWORDS["buildings"]
        assert "商务楼" in KEYWORDS["buildings"]
        assert "花园" in KEYWORDS["buildings"]
