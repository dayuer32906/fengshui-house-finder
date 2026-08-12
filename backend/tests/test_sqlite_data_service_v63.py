"""
V6.3 SQLite 持久层 + 收藏夹同步测试（2026-08-12）
====================================================

覆盖：
  1. SqliteStore 基础 CRUD（connect / init_db / upsert / select）
  2. SqliteDataService 实现 IDataService
  3. /api/favorites 端点（GET 列表 / POST 添加 / DELETE 移除 / GET IDs）
  4. 用户隔离（user_id 维度）
  5. 收藏去重（同一小区二次添加不报错）
  6. 端到端：保存评估 + 添加收藏 + 全部检索
  7. 边界：非收藏删除 404 / 坐标越界 422
  8. WAL 模式启用验证
"""
import asyncio
import os
import tempfile
from datetime import datetime
from typing import AsyncGenerator

import pytest
import httpx

from backend.interfaces import Evaluation, FavoriteEntry
from backend.data.sqlite_store import SqliteStore, DataStoreError
from backend.services.sqlite_data_service import SqliteDataService
from backend.services.amap_service import InMemoryDataService
from backend.api.dependencies import init_data_service, close_data_service, get_data_service, _data_service
from backend.main import create_app


# ==================== Fixtures ====================

@pytest.fixture
def tmp_db_path(tmp_path):
    """每个测试用临时数据库文件"""
    return str(tmp_path / "test_fengshui.db")


@pytest.fixture
async def store(tmp_db_path):
    s = SqliteStore(db_path=tmp_db_path)
    await s.connect()
    await s.init_db()
    yield s
    await s.close()


@pytest.fixture
async def data_service(store):
    return SqliteDataService(store=store)


@pytest.fixture
async def app_with_test_db(tmp_db_path, monkeypatch):
    """使用临时数据库的 FastAPI app"""
    monkeypatch.setenv("FENGSHUI_DB_PATH", tmp_db_path)
    app = create_app()
    yield app


@pytest.fixture
async def client(app_with_test_db):
    # 手动触发 lifespan 初始化（httpx ASGITransport 不触发 lifespan）
    from backend.api.dependencies import init_data_service, close_data_service
    await init_data_service()
    transport = httpx.ASGITransport(app=app_with_test_db)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    await close_data_service()


# ==================== 用例 1: SqliteStore 基础 ====================

class TestSqliteStoreBasic:
    @pytest.mark.asyncio
    async def test_connect_creates_file(self, tmp_db_path):
        s = SqliteStore(db_path=tmp_db_path)
        assert not os.path.exists(tmp_db_path)
        await s.connect()
        assert os.path.exists(tmp_db_path)
        await s.close()

    @pytest.mark.asyncio
    async def test_wal_mode_enabled(self, store):
        cur = await store.conn.execute("PRAGMA journal_mode")
        row = await cur.fetchone()
        assert row[0].lower() == "wal"

    @pytest.mark.asyncio
    async def test_schema_applied(self, store):
        cur = await store.conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
        )
        rows = await cur.fetchall()
        tables = {r[0] for r in rows}
        assert "evaluations" in tables
        assert "favorites" in tables

    @pytest.mark.asyncio
    async def test_indexes_created(self, store):
        cur = await store.conn.execute(
            "SELECT name FROM sqlite_master WHERE type='index' ORDER BY name"
        )
        rows = await cur.fetchall()
        indexes = {r[0] for r in rows}
        assert "idx_favorites_user" in indexes
        assert "idx_evaluations_evaluated_at" in indexes

    @pytest.mark.asyncio
    async def test_double_connect_safe(self, tmp_db_path):
        s = SqliteStore(db_path=tmp_db_path)
        await s.connect()
        await s.connect()  # 第二次连接不报错
        assert s._conn is not None
        await s.close()

    @pytest.mark.asyncio
    async def test_close_idempotent(self, tmp_db_path):
        s = SqliteStore(db_path=tmp_db_path)
        await s.connect()
        await s.close()
        await s.close()  # 重复关闭不报错


# ==================== 用例 2: SqliteStore Evaluation CRUD ====================

class TestSqliteStoreEvaluation:
    @pytest.mark.asyncio
    async def test_upsert_and_get(self, store):
        ev = Evaluation(
            community_id="c001", total_score=80,
            layout_type="uJu", layout_name="U型局",
            issue_details=["无"], bonus_details=[],
            data_sufficient=True,
        )
        await store.upsert_evaluation(ev)
        result = await store.get_evaluation("c001")
        assert result is not None
        assert result.community_id == "c001"
        assert result.total_score == 80
        assert result.layout_type == "uJu"
        assert result.issue_details == ["无"]
        assert result.data_sufficient is True

    @pytest.mark.asyncio
    async def test_get_nonexistent(self, store):
        assert await store.get_evaluation("nope") is None

    @pytest.mark.asyncio
    async def test_upsert_overwrite(self, store):
        ev1 = Evaluation(community_id="c002", total_score=50, data_sufficient=True)
        await store.upsert_evaluation(ev1)
        ev2 = Evaluation(community_id="c002", total_score=80, data_sufficient=True)
        await store.upsert_evaluation(ev2)
        result = await store.get_evaluation("c002")
        assert result.total_score == 80

    @pytest.mark.asyncio
    async def test_issue_details_json_roundtrip(self, store):
        ev = Evaluation(
            community_id="c003", total_score=40, has_issue=True,
            issue_details=["路冲", "白虎过堂", "反弓水"],
            bonus_details=["玉带环腰"],
            data_sufficient=True,
        )
        await store.upsert_evaluation(ev)
        result = await store.get_evaluation("c003")
        assert result.issue_details == ["路冲", "白虎过堂", "反弓水"]
        assert result.bonus_details == ["玉带环腰"]
        assert result.has_issue is True

    @pytest.mark.asyncio
    async def test_chinese_address_roundtrip(self, store):
        ev = Evaluation(
            community_id="c004", total_score=70,
            note="位于深圳市南山区科技园",
            data_sufficient=True,
        )
        await store.upsert_evaluation(ev)
        result = await store.get_evaluation("c004")
        assert "深圳市南山区" in result.note


# ==================== 用例 3: SqliteStore Favorite CRUD ====================

class TestSqliteStoreFavorite:
    @pytest.mark.asyncio
    async def test_upsert_and_get_ids(self, store):
        e = FavoriteEntry(user_id="u1", community_id="c1", community_name="小区A")
        await store.upsert_favorite(e)
        ids = await store.get_favorite_ids("u1")
        assert ids == ["c1"]

    @pytest.mark.asyncio
    async def test_upsert_overwrite_same_id(self, store):
        e1 = FavoriteEntry(user_id="u1", community_id="c1", community_name="旧名", score=50)
        e2 = FavoriteEntry(user_id="u1", community_id="c1", community_name="新名", score=80)
        await store.upsert_favorite(e1)
        await store.upsert_favorite(e2)
        detail = await store.get_favorites_detail("u1")
        assert len(detail) == 1
        assert detail[0].community_name == "新名"
        assert detail[0].score == 80

    @pytest.mark.asyncio
    async def test_user_isolation(self, store):
        e1 = FavoriteEntry(user_id="alice", community_id="c1", community_name="A小区")
        e2 = FavoriteEntry(user_id="bob", community_id="c2", community_name="B小区")
        await store.upsert_favorite(e1)
        await store.upsert_favorite(e2)
        assert await store.get_favorite_ids("alice") == ["c1"]
        assert await store.get_favorite_ids("bob") == ["c2"]
        assert await store.get_favorite_ids("nobody") == []

    @pytest.mark.asyncio
    async def test_get_favorites_detail_ordered(self, store):
        # 不同 created_at 顺序
        e1 = FavoriteEntry(user_id="u1", community_id="c1", created_at="2026-01-01T00:00:00")
        e2 = FavoriteEntry(user_id="u1", community_id="c2", created_at="2026-01-03T00:00:00")
        e3 = FavoriteEntry(user_id="u1", community_id="c3", created_at="2026-01-02T00:00:00")
        await store.upsert_favorite(e1)
        await store.upsert_favorite(e2)
        await store.upsert_favorite(e3)
        detail = await store.get_favorites_detail("u1")
        assert [d.community_id for d in detail] == ["c2", "c3", "c1"]

    @pytest.mark.asyncio
    async def test_delete_favorite_success(self, store):
        e = FavoriteEntry(user_id="u1", community_id="c1")
        await store.upsert_favorite(e)
        deleted = await store.delete_favorite("u1", "c1")
        assert deleted is True
        assert await store.get_favorite_ids("u1") == []

    @pytest.mark.asyncio
    async def test_delete_nonexistent(self, store):
        deleted = await store.delete_favorite("u1", "nope")
        assert deleted is False


# ==================== 用例 4: SqliteDataService 接口合规 ====================

class TestSqliteDataService:
    @pytest.mark.asyncio
    async def test_save_and_get_evaluation(self, data_service):
        ev = Evaluation(community_id="c1", total_score=80, data_sufficient=True)
        await data_service.save_evaluation(ev)
        result = await data_service.get_evaluation("c1")
        assert result.total_score == 80

    @pytest.mark.asyncio
    async def test_favorite_with_metadata(self, data_service):
        await data_service.save_favorite(
            user_id="u1", community_id="c1",
            community_name="海岸城", community_address="南山区",
            community_lng=113.92, community_lat=22.52, score=85,
        )
        detail = await data_service.get_favorites_detail("u1")
        assert len(detail) == 1
        assert detail[0].community_name == "海岸城"
        assert detail[0].community_lng == 113.92
        assert detail[0].score == 85


# ==================== 用例 5: /api/favorites 端点 ====================

class TestFavoritesAPI:
    @pytest.mark.asyncio
    async def test_list_empty(self, client):
        resp = await client.get("/api/favorites", params={"user_id": "new_user_001"})
        assert resp.status_code == 200
        body = resp.json()
        assert body["count"] == 0
        assert body["favorites"] == []

    @pytest.mark.asyncio
    async def test_add_then_list(self, client):
        # POST
        resp = await client.post("/api/favorites", json={
            "user_id": "u1",
            "community_id": "c1",
            "community_name": "海岸城",
            "community_address": "南山区科苑路",
            "community_lng": 113.92,
            "community_lat": 22.52,
            "score": 85,
        })
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "ok"

        # GET
        resp = await client.get("/api/favorites", params={"user_id": "u1"})
        body = resp.json()
        assert body["count"] == 1
        assert body["favorites"][0]["community_name"] == "海岸城"
        assert body["favorites"][0]["score"] == 85

    @pytest.mark.asyncio
    async def test_add_idempotent(self, client):
        """同一小区二次添加不报错（更新元数据）"""
        for i in range(2):
            resp = await client.post("/api/favorites", json={
                "user_id": "u1", "community_id": "c1",
                "community_name": f"小区v{i+1}", "score": 70 + i*10,
            })
            assert resp.status_code == 200

        resp = await client.get("/api/favorites", params={"user_id": "u1"})
        body = resp.json()
        assert body["count"] == 1
        assert body["favorites"][0]["community_name"] == "小区v2"
        assert body["favorites"][0]["score"] == 80

    @pytest.mark.asyncio
    async def test_delete_favorite(self, client):
        await client.post("/api/favorites", json={
            "user_id": "u1", "community_id": "c1", "community_name": "A"
        })
        resp = await client.delete("/api/favorites/c1", params={"user_id": "u1"})
        assert resp.status_code == 200
        body = resp.json()
        assert body["deleted"] is True

        # 验证已删除
        resp = await client.get("/api/favorites", params={"user_id": "u1"})
        assert resp.json()["count"] == 0

    @pytest.mark.asyncio
    async def test_delete_nonexistent_404(self, client):
        resp = await client.delete("/api/favorites/nonexistent", params={"user_id": "u1"})
        assert resp.status_code == 404
        assert resp.json()["detail"] == "FAVORITE_NOT_FOUND"

    @pytest.mark.asyncio
    async def test_get_ids_endpoint(self, client):
        for cid in ["c1", "c2", "c3"]:
            await client.post("/api/favorites", json={
                "user_id": "u1", "community_id": cid, "community_name": f"小区{cid}"
            })
        resp = await client.get("/api/favorites/ids", params={"user_id": "u1"})
        body = resp.json()
        assert body["count"] == 3
        assert set(body["community_ids"]) == {"c1", "c2", "c3"}

    @pytest.mark.asyncio
    async def test_user_isolation(self, client):
        await client.post("/api/favorites", json={"user_id": "alice", "community_id": "c1", "community_name": "A"})
        await client.post("/api/favorites", json={"user_id": "bob", "community_id": "c2", "community_name": "B"})

        resp_a = await client.get("/api/favorites", params={"user_id": "alice"})
        resp_b = await client.get("/api/favorites", params={"user_id": "bob"})
        assert resp_a.json()["count"] == 1
        assert resp_a.json()["favorites"][0]["community_name"] == "A"
        assert resp_b.json()["count"] == 1
        assert resp_b.json()["favorites"][0]["community_name"] == "B"

    @pytest.mark.asyncio
    async def test_add_validation_lng_out_of_range(self, client):
        resp = await client.post("/api/favorites", json={
            "user_id": "u1", "community_id": "c1",
            "community_lng": 200.0,  # 越界
        })
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_add_validation_missing_community_id(self, client):
        resp = await client.post("/api/favorites", json={
            "user_id": "u1",
            "community_name": "无ID",
        })
        assert resp.status_code == 422


# ==================== 用例 6: 端到端（evaluation + favorite）====================

class TestEndToEnd:
    @pytest.mark.asyncio
    async def test_full_workflow(self, client):
        """完整工作流：搜索 → 评估 → 收藏 → 列表 → 跳转"""
        # 1. 保存评估
        resp = await client.post("/api/evaluations", json={
            "community_id": "c_e2e_001",
            "total_score": 82,
            "layout_type": "uJu",
            "layout_name": "U型局",
            "data_sufficient": True,
            "issue_details": [],
        })
        assert resp.status_code == 200

        # 2. 添加收藏
        resp = await client.post("/api/favorites", json={
            "user_id": "default",
            "community_id": "c_e2e_001",
            "community_name": "海岸城",
            "community_address": "南山区",
            "community_lng": 113.92,
            "community_lat": 22.52,
            "score": 82,
        })
        assert resp.status_code == 200

        # 3. 获取评估
        resp = await client.get("/api/evaluations/c_e2e_001")
        assert resp.status_code == 200
        assert resp.json()["total_score"] == 82

        # 4. 获取收藏列表
        resp = await client.get("/api/favorites", params={"user_id": "default"})
        body = resp.json()
        assert body["count"] == 1
        assert body["favorites"][0]["score"] == 82

        # 5. 通过 ID 列表验证
        resp = await client.get("/api/favorites/ids", params={"user_id": "default"})
        assert resp.json()["community_ids"] == ["c_e2e_001"]


# ==================== 用例 7: 边界 & 异常 ====================

class TestEdgeCases:
    @pytest.mark.asyncio
    async def test_empty_user_id_rejected(self, client):
        resp = await client.get("/api/favorites", params={"user_id": ""})
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_data_persistence_across_reopen(self, tmp_db_path):
        """数据库关闭再打开，数据仍存在"""
        s1 = SqliteStore(db_path=tmp_db_path)
        await s1.connect()
        await s1.init_db()
        await s1.upsert_evaluation(Evaluation(community_id="persist_test", total_score=99, data_sufficient=True))
        await s1.close()

        s2 = SqliteStore(db_path=tmp_db_path)
        await s2.connect()
        await s2.init_db()
        result = await s2.get_evaluation("persist_test")
        assert result is not None
        assert result.total_score == 99
        await s2.close()
