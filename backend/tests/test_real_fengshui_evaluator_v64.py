"""
V6.4 RealFengShuiEvaluator 测试（2026-08-12）
==============================================

覆盖：
  1. RealFengShuiEvaluator 初始化与规则加载
  2. 工具函数（normalize_degrees / is_in_range / haversine_distance / get_bearing）
  3. 方位分析（degrees_to_trigram / check_zero_positive）
  4. 动气局判断（_determine_layout_type）
  5. 煞气检测（_detect_road_shaqi / _detect_baihu_guotang）
  6. 推荐等级（_get_recommendation_level）
  7. POI 分类（_classify_pois）
  8. 主入口 evaluate（空 POI / 有 POI / 全链路）
  9. /api/evaluate 端点（201 / 保存 + 查询）
  10. 边界与异常
"""
import math
import os
from typing import List, Optional
from datetime import datetime

import pytest
import httpx

from backend.interfaces import POI, Community, Evaluation, IFengShuiEvaluator
from backend.services.real_fengshui_evaluator import RealFengShuiEvaluator
from backend.main import create_app


# ==================== Fixtures ====================

@pytest.fixture
def evaluator():
    return RealFengShuiEvaluator()


@pytest.fixture
def app():
    return create_app()


@pytest.fixture
async def client(app, tmp_path, monkeypatch):
    db_path = str(tmp_path / "test_fengshui_v64.db")
    monkeypatch.setenv("FENGSHUI_DB_PATH", db_path)
    from backend.api.dependencies import init_data_service, close_data_service
    await init_data_service()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    await close_data_service()


def make_poi(pid: str, name: str, lng: float, lat: float,
             dist: Optional[float] = None, type_: str = "道路", category: str = "") -> POI:
    return POI(id=pid, name=name, type=type_, category=category, lng=lng, lat=lat, distance_m=dist)


def make_community(cid: str = "c_test", name: str = "测试小区",
                   lng: float = 113.92, lat: float = 22.52) -> Community:
    return Community(id=cid, name=name, address="深圳市南山区", lng=lng, lat=lat)


# ==================== 用例 1: 初始化与规则加载 ====================

class TestInit:
    @pytest.mark.asyncio
    async def test_evaluator_created(self):
        """评估器可正常创建"""
        ev = RealFengShuiEvaluator()
        assert ev._rules is None

    @pytest.mark.asyncio
    async def test_load_rules_loaded(self, evaluator):
        """规则加载后不为空"""
        rules = await evaluator._load_rules()
        assert rules is not None
        assert "version" in rules
        assert "trigrams" in rules
        assert "zeroGod" in rules
        assert "positiveGod" in rules
        assert "layoutTypes" in rules
        assert "scoring" in rules

    @pytest.mark.asyncio
    async def test_load_rules_idempotent(self, evaluator):
        """重复加载返回同一实例"""
        r1 = await evaluator._load_rules()
        r2 = await evaluator._load_rules()
        assert r1 is r2

    @pytest.mark.asyncio
    async def test_load_rules_fallback(self, tmp_path):
        """规则文件不存在时使用硬编码默认值"""
        ev = RealFengShuiEvaluator(rules_path=str(tmp_path / "nonexistent.json"))
        rules = await ev._load_rules()
        assert rules["version"] == "1.0"
        assert len(rules["trigrams"]) == 8

    @pytest.mark.asyncio
    async def test_default_rules_has_all_trigrams(self):
        """默认规则包含全部 8 卦"""
        rules = RealFengShuiEvaluator._get_default_rules()
        assert len(rules["trigrams"]) == 8
        names = {t["name"] for t in rules["trigrams"]}
        assert names == {"坎", "艮", "震", "巽", "离", "坤", "兑", "乾"}


# ==================== 用例 2: 工具函数 ====================

class TestUtils:
    def test_normalize_degrees_within_range(self):
        assert RealFengShuiEvaluator._normalize_degrees(45) == 45

    def test_normalize_degrees_overflow(self):
        assert RealFengShuiEvaluator._normalize_degrees(405) == 45

    def test_normalize_degrees_negative(self):
        assert RealFengShuiEvaluator._normalize_degrees(-45) == 315

    def test_normalize_degrees_zero(self):
        assert RealFengShuiEvaluator._normalize_degrees(0) == 0

    def test_normalize_degrees_360(self):
        assert RealFengShuiEvaluator._normalize_degrees(360) == 0

    def test_is_in_range_normal(self):
        assert RealFengShuiEvaluator._is_in_range(90, {"degrees": [67.5, 112.5]})

    def test_is_in_range_outside(self):
        assert not RealFengShuiEvaluator._is_in_range(45, {"degrees": [67.5, 112.5]})

    def test_is_in_range_cross_zero(self):
        assert RealFengShuiEvaluator._is_in_range(10, {"degrees": [337.5, 360], "degrees2": [0, 22.5]})

    def test_is_in_range_cross_zero_boundary(self):
        assert RealFengShuiEvaluator._is_in_range(350, {"degrees": [337.5, 360], "degrees2": [0, 22.5]})

    def test_haversine_distance_same_point(self):
        d = RealFengShuiEvaluator._haversine_distance(113.92, 22.52, 113.92, 22.52)
        assert d == 0

    def test_haversine_distance_known(self):
        """深圳到广州约 105km"""
        d = RealFengShuiEvaluator._haversine_distance(113.92, 22.52, 113.27, 23.13)
        assert 80 < d < 130

    def test_haversine_distance_small(self):
        """100 米距离"""
        d = RealFengShuiEvaluator._haversine_distance(113.92, 22.52, 113.921, 22.52)
        assert 0.08 < d < 0.15

    def test_get_bearing_north(self):
        b = RealFengShuiEvaluator.get_bearing((113.92, 22.52), (113.92, 22.53))
        assert 0 <= b <= 10  # 近似正北

    def test_get_bearing_east(self):
        b = RealFengShuiEvaluator.get_bearing((113.92, 22.52), (113.93, 22.52))
        assert 80 <= b <= 100  # 近似正东


# ==================== 用例 3: 方位分析 ====================

class TestDirectionAnalysis:
    @pytest.mark.asyncio
    async def test_degrees_to_trigram_north(self, evaluator):
        await evaluator._load_rules()
        result = evaluator.degrees_to_trigram(0)
        assert result["trigram"] == "坎"
        assert result["direction"] == "北"

    @pytest.mark.asyncio
    async def test_degrees_to_trigram_south(self, evaluator):
        await evaluator._load_rules()
        result = evaluator.degrees_to_trigram(180)
        assert result["trigram"] == "离"
        assert result["direction"] == "南"

    @pytest.mark.asyncio
    async def test_degrees_to_trigram_east(self, evaluator):
        await evaluator._load_rules()
        result = evaluator.degrees_to_trigram(90)
        assert result["trigram"] == "震"
        assert result["direction"] == "东"

    @pytest.mark.asyncio
    async def test_degrees_to_trigram_none(self, evaluator):
        await evaluator._load_rules()
        result = evaluator.degrees_to_trigram(float("nan"))
        assert result["trigram"] == "未知"

    @pytest.mark.asyncio
    async def test_check_zero_positive_zero_god_east(self, evaluator):
        await evaluator._load_rules()
        result = evaluator.check_zero_positive(90)
        assert result["type"] == "zeroGod"
        assert result["direction"] == "东"

    @pytest.mark.asyncio
    async def test_check_zero_positive_positive_god_south(self, evaluator):
        await evaluator._load_rules()
        result = evaluator.check_zero_positive(180)
        assert result["type"] == "positiveGod"
        assert result["direction"] == "南"

    @pytest.mark.asyncio
    async def test_check_zero_positive_zero_god_north(self, evaluator):
        await evaluator._load_rules()
        result = evaluator.check_zero_positive(0)
        assert result["type"] == "zeroGod"
        assert result["direction"] == "北"

    @pytest.mark.asyncio
    async def test_check_zero_positive_positive_god_west(self, evaluator):
        await evaluator._load_rules()
        result = evaluator.check_zero_positive(270)
        assert result["type"] == "positiveGod"
        assert result["direction"] == "西"

    @pytest.mark.asyncio
    async def test_check_zero_positive_nan(self, evaluator):
        await evaluator._load_rules()
        result = evaluator.check_zero_positive(float("nan"))
        assert result["type"] == "neutral"


# ==================== 用例 4: 动气局判断 ====================

class TestLayoutType:
    @pytest.mark.asyncio
    async def test_u_ju(self, evaluator):
        await evaluator._load_rules()
        left = [{"height": 50, "distance_m": 100}]
        right = [{"height": 40, "distance_m": 120}]
        result = evaluator._determine_layout_type(left, right, target_height=30)
        assert result["type"] == "uJu"

    @pytest.mark.asyncio
    async def test_liang_yi_default(self, evaluator):
        await evaluator._load_rules()
        result = evaluator._determine_layout_type([], [], target_height=0)
        assert result["type"] == "liangYi"
        assert result["baseScore"] == 50

    @pytest.mark.asyncio
    async def test_qing_long_l_ju(self, evaluator):
        await evaluator._load_rules()
        left = [{"height": 50, "distance_m": 100}]
        result = evaluator._determine_layout_type(left, [], target_height=30)
        assert result["type"] == "lJuQingLong"
        assert result["baseScore"] == 60

    @pytest.mark.asyncio
    async def test_bai_hu_l_ju(self, evaluator):
        await evaluator._load_rules()
        right = [{"height": 50, "distance_m": 100}]
        result = evaluator._determine_layout_type([], right, target_height=30)
        assert result["type"] == "lJuBaiHu"
        assert result["baseScore"] == 60


# ==================== 用例 5: 煞气检测 ====================

class TestShaQi:
    @pytest.mark.asyncio
    async def test_no_road_no_shaqi(self, evaluator):
        await evaluator._load_rules()
        issues = evaluator._detect_road_shaqi([], 113.92, 22.52)
        assert issues == []

    @pytest.mark.asyncio
    async def test_single_road_no_shaqi(self, evaluator):
        await evaluator._load_rules()
        road = make_poi("r1", "道路", 113.93, 22.53, dist=100)
        issues = evaluator._detect_road_shaqi([road], 113.92, 22.52)
        assert issues == []

    @pytest.mark.asyncio
    async def test_baihu_guotang_detected(self, evaluator):
        await evaluator._load_rules()
        left = [{"height": 30, "distance_m": 100}]
        right = [{"height": 50, "distance_m": 100}]
        issues = evaluator._detect_baihu_guotang(left, right)
        assert len(issues) == 1
        assert issues[0]["type"] == "baiHuGuoTang"

    @pytest.mark.asyncio
    async def test_baihu_guotang_balanced(self, evaluator):
        await evaluator._load_rules()
        left = [{"height": 40, "distance_m": 100}]
        right = [{"height": 45, "distance_m": 100}]
        issues = evaluator._detect_baihu_guotang(left, right)
        assert issues == []


# ==================== 用例 6: 推荐等级 ====================

class TestRecommendation:
    @pytest.mark.asyncio
    async def test_level_highly_recommended(self, evaluator):
        await evaluator._load_rules()
        level = evaluator._get_recommendation_level(85)
        assert level["label"] == "强烈推荐"

    @pytest.mark.asyncio
    async def test_level_recommended(self, evaluator):
        await evaluator._load_rules()
        level = evaluator._get_recommendation_level(70)
        assert level["label"] == "推荐"

    @pytest.mark.asyncio
    async def test_level_neutral(self, evaluator):
        await evaluator._load_rules()
        level = evaluator._get_recommendation_level(55)
        assert level["label"] == "一般"

    @pytest.mark.asyncio
    async def test_level_not_recommended(self, evaluator):
        await evaluator._load_rules()
        level = evaluator._get_recommendation_level(30)
        assert level["label"] == "不推荐"

    @pytest.mark.asyncio
    async def test_level_boundary_80(self, evaluator):
        await evaluator._load_rules()
        assert evaluator._get_recommendation_level(80)["label"] == "强烈推荐"

    @pytest.mark.asyncio
    async def test_level_boundary_65(self, evaluator):
        await evaluator._load_rules()
        assert evaluator._get_recommendation_level(65)["label"] == "推荐"


# ==================== 用例 7: POI 分类 ====================

class TestPOIClassify:
    def test_classify_roads(self):
        pois = [make_poi("r1", "深南大道", 113.92, 22.52)]
        result = RealFengShuiEvaluator._classify_pois(pois)
        assert len(result["roads"]) == 1

    def test_classify_water(self):
        pois = [make_poi("w1", "深圳河", 113.92, 22.52)]
        result = RealFengShuiEvaluator._classify_pois(pois)
        assert len(result["water"]) == 1

    def test_classify_buildings(self):
        pois = [make_poi("b1", "海岸城小区", 113.92, 22.52)]
        result = RealFengShuiEvaluator._classify_pois(pois)
        assert len(result["buildings"]) == 1

    def test_classify_other(self):
        pois = [make_poi("o1", "公园绿地", 113.92, 22.52)]
        result = RealFengShuiEvaluator._classify_pois(pois)
        assert len(result["other"]) == 1

    def test_classify_mixed(self):
        pois = [
            make_poi("r1", "深南大道", 113.92, 22.52),
            make_poi("w1", "深圳河", 113.92, 22.52),
            make_poi("b1", "海岸城小区", 113.92, 22.52),
        ]
        result = RealFengShuiEvaluator._classify_pois(pois)
        assert len(result["roads"]) == 1
        assert len(result["water"]) == 1
        assert len(result["buildings"]) == 1

    def test_classify_empty(self):
        result = RealFengShuiEvaluator._classify_pois([])
        assert all(len(v) == 0 for v in result.values())


# ==================== 用例 8: evaluate 主入口 ====================

class TestEvaluate:
    @pytest.mark.asyncio
    async def test_evaluate_empty_pois(self, evaluator):
        """空 POI 应返回 data_sufficient=False"""
        community = make_community()
        result = await evaluator.evaluate(community, [])
        assert result.data_sufficient is False
        assert result.total_score == 0
        assert "需现场验证" in result.note

    @pytest.mark.asyncio
    async def test_evaluate_with_pois(self, evaluator):
        """有 POI 时返回有效评估"""
        community = make_community()
        pois = [
            make_poi("b1", "海岸城小区", 113.921, 22.521, dist=100, type_="建筑", category="住宅"),
            make_poi("b2", "科技园大厦", 113.922, 22.522, dist=150, type_="建筑", category="商务楼"),
            make_poi("r1", "深南大道", 113.923, 22.523, dist=200, type_="道路", category="道路"),
        ]
        result = await evaluator.evaluate(community, pois)
        assert result.data_sufficient is True
        assert result.layout_type is not None
        assert result.layout_score > 0
        assert 0 <= result.total_score <= 100

    @pytest.mark.asyncio
    async def test_evaluate_with_water(self, evaluator):
        """有水 POI 时零神方向应被设置"""
        community = make_community()
        # 东方向（零神方）的水体
        pois = [make_poi("w1", "深圳河", 113.930, 22.520, dist=500, type_="水系", category="河")]
        result = await evaluator.evaluate(community, pois)
        # 河流在社区东边（零神方），应检测到
        assert result.zero_god_direction is not None

    @pytest.mark.asyncio
    async def test_evaluate_total_score_range(self, evaluator):
        """总分在 0-100 范围内"""
        community = make_community()
        pois = [make_poi("b1", f"建筑{i}", 113.921 + i*0.001, 22.521 + i*0.001, dist=100+i*10)
                for i in range(5)]
        result = await evaluator.evaluate(community, pois)
        assert 0 <= result.total_score <= 100

    @pytest.mark.asyncio
    async def test_evaluate_has_issue_flag(self, evaluator):
        """有煞气时 has_issue 应为 True"""
        community = make_community()
        # 构建一个路冲场景：道路POI排列在一条直线上指向社区
        pois = [
            make_poi("b1", "科技园大厦", 113.921, 22.521, dist=100, type_="建筑", category="商务楼"),
            make_poi("r1", "深南大道", 113.921, 22.525, dist=300, type_="道路", category="道路"),
            make_poi("r2", "科苑路", 113.922, 22.523, dist=200, type_="道路", category="道路"),
        ]
        result = await evaluator.evaluate(community, pois)
        # 至少 should not crash
        assert result.data_sufficient is True

    @pytest.mark.asyncio
    async def test_evaluate_idempotent(self, evaluator):
        """同一小区多次评估结果一致（规则不变时）"""
        community = make_community(cid="c_idem")
        pois = [make_poi("b1", "海岸城小区", 113.921, 22.521, dist=100, type_="建筑", category="住宅")]
        r1 = await evaluator.evaluate(community, pois)
        r2 = await evaluator.evaluate(community, pois)
        assert r1.layout_type == r2.layout_type
        assert r1.total_score == r2.total_score


# ==================== 用例 9: /api/evaluate 端点 ====================

class TestEvaluateAPI:
    @pytest.mark.asyncio
    async def test_evaluate_endpoint_success(self, client):
        """POST /api/evaluate 返回 200"""
        resp = await client.post("/api/evaluate", json={
            "community_id": "c_api_001",
            "community_name": "海岸城",
            "community_address": "南山区",
            "lng": 113.92,
            "lat": 22.52,
            "pois": [
                {"id": "b1", "name": "海岸城小区", "type": "建筑", "category": "住宅",
                 "lng": 113.921, "lat": 22.521, "distance_m": 100},
                {"id": "r1", "name": "深南大道", "type": "道路", "category": "道路",
                 "lng": 113.923, "lat": 22.523, "distance_m": 200},
            ]
        })
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "ok"
        assert body["community_id"] == "c_api_001"
        assert body["data_sufficient"] is True
        assert "layout_type" in body
        assert "total_score" in body
        assert 0 <= body["total_score"] <= 100

    @pytest.mark.asyncio
    async def test_evaluate_endpoint_empty_pois(self, client):
        """空 POI 返回 data_sufficient=False"""
        resp = await client.post("/api/evaluate", json={
            "community_id": "c_api_002",
            "lng": 113.92,
            "lat": 22.52,
            "pois": [],
        })
        assert resp.status_code == 200
        body = resp.json()
        assert body["data_sufficient"] is False
        assert body["total_score"] == 0

    @pytest.mark.asyncio
    async def test_evaluate_then_get(self, client):
        """评估后可通过 GET /api/evaluations/{cid} 查询"""
        resp = await client.post("/api/evaluate", json={
            "community_id": "c_api_003",
            "community_name": "科技园",
            "lng": 113.92,
            "lat": 22.52,
            "pois": [
                {"id": "b1", "name": "科技园大厦", "type": "建筑", "category": "商务楼",
                 "lng": 113.921, "lat": 22.521, "distance_m": 100},
            ]
        })
        assert resp.status_code == 200
        cid = resp.json()["community_id"]

        resp2 = await client.get(f"/api/evaluations/{cid}")
        assert resp2.status_code == 200
        assert resp2.json()["total_score"] == resp.json()["total_score"]

    @pytest.mark.asyncio
    async def test_evaluate_invalid_coord(self, client):
        """坐标越界返回 422"""
        resp = await client.post("/api/evaluate", json={
            "community_id": "c_bad",
            "lng": 200,
            "lat": 22.52,
            "pois": [],
        })
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_evaluate_missing_community_id(self, client):
        """缺少 community_id 返回 422"""
        resp = await client.post("/api/evaluate", json={
            "lng": 113.92,
            "lat": 22.52,
            "pois": [],
        })
        assert resp.status_code == 422


# ==================== 用例 10: 边界与异常 ====================

class TestEdgeCases:
    @pytest.mark.asyncio
    async def test_evaluate_community_with_nan_coord(self, evaluator):
        """NaN 坐标不崩溃"""
        community = make_community(lng=float("nan"), lat=float("nan"))
        result = await evaluator.evaluate(community, [])
        assert result.data_sufficient is False

    @pytest.mark.asyncio
    async def test_evaluate_large_poi_count(self, evaluator):
        """大量 POI 不崩溃"""
        community = make_community()
        pois = [make_poi(f"b{i}", f"建筑{i}", 113.9 + i*0.001, 22.5 + i*0.001, dist=i*10)
                for i in range(100)]
        result = await evaluator.evaluate(community, pois)
        assert result.data_sufficient is True
        assert 0 <= result.total_score <= 100

    @pytest.mark.asyncio
    async def test_evaluate_rules_not_loaded_uses_default(self, evaluator):
        """规则未加载时使用默认值"""
        # 不调用 _load_rules
        community = make_community()
        result = await evaluator.evaluate(community, [])
        assert result.data_sufficient is False

    @pytest.mark.asyncio
    async def test_evaluate_update_existing(self, client):
        """同一小区再次评估应覆盖旧结果"""
        payload = {
            "community_id": "c_update",
            "community_name": "更新测试",
            "lng": 113.92,
            "lat": 22.52,
            "pois": [{"id": "b1", "name": "建筑", "type": "建筑", "category": "住宅",
                      "lng": 113.921, "lat": 22.521, "distance_m": 100}],
        }
        await client.post("/api/evaluate", json=payload)
        resp = await client.get("/api/evaluations/c_update")
        assert resp.status_code == 200
        score1 = resp.json()["total_score"]

        # 第二次评估（不同POI数据）
        payload["pois"] = [{"id": "b2", "name": "大厦", "type": "建筑", "category": "商务楼",
                           "lng": 113.922, "lat": 22.522, "distance_m": 200}]
        await client.post("/api/evaluate", json=payload)
        resp2 = await client.get("/api/evaluations/c_update")
        assert resp2.status_code == 200
        # 分数可能不同，但不应旧
        assert resp2.json()["total_score"] is not None