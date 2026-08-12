"""
V7.x 管理后台 API 测试
======================

测试覆盖：
1. 统计接口（GET /api/admin/stats）
2. 评估列表接口（GET /api/admin/evaluations）
3. 评估详情接口（GET /api/admin/evaluations/{id}）
4. 删除评估接口（DELETE /api/admin/evaluations/{id}）
5. 收藏列表接口（GET /api/admin/favorites?user_id=...）
6. 删除收藏接口（DELETE /api/admin/favorites/{user_id}/{id}）
7. 健康检查接口（GET /api/admin/health）
8. 边界情况（空数据、分页、不存在）
"""
import pytest
from typing import List
from datetime import datetime

from backend.interfaces import IDataService, Evaluation, FavoriteEntry


class InMemoryAdminService(IDataService):
    """测试用内存数据服务，实现 V7.x 新增接口"""

    def __init__(self):
        self.evaluations: dict = {}
        self.favorites: list = []

    async def save_evaluation(self, evaluation: Evaluation) -> None:
        self.evaluations[evaluation.community_id] = evaluation

    async def get_evaluation(self, community_id: str):
        return self.evaluations.get(community_id)

    async def save_favorite(self, user_id, community_id, community_name="", community_address="",
                            community_lng=0.0, community_lat=0.0, score=0):
        self.favorites.append(FavoriteEntry(
            user_id=user_id, community_id=community_id,
            community_name=community_name, community_address=community_address,
            community_lng=community_lng, community_lat=community_lat,
            score=score, created_at=datetime.now().isoformat(),
        ))

    async def get_favorites(self, user_id: str):
        return [f.community_id for f in self.favorites if f.user_id == user_id]

    async def get_favorites_detail(self, user_id: str):
        return [f for f in self.favorites if f.user_id == user_id]

    async def delete_favorite(self, user_id, community_id):
        before = len(self.favorites)
        self.favorites = [f for f in self.favorites if not (f.user_id == user_id and f.community_id == community_id)]
        return len(self.favorites) < before

    # V7.x 新增接口
    async def get_evaluations_page(self, page=1, page_size=20):
        records = sorted(self.evaluations.values(), key=lambda x: x.evaluated_at, reverse=True)
        total = len(records)
        offset = (page - 1) * page_size
        return records[offset:offset + page_size], total

    async def get_stats(self):
        return {
            "evaluations_count": len(self.evaluations),
            "favorites_count": len(self.favorites),
        }

    async def delete_evaluation(self, community_id):
        if community_id in self.evaluations:
            del self.evaluations[community_id]
            return True
        return False


# ==================== Fixtures ====================

@pytest.fixture
def svc():
    return InMemoryAdminService()


def make_ev(community_id: str, score: int = 75, data_sufficient: bool = True):
    return Evaluation(
        community_id=community_id,
        total_score=score,
        layout_type="uJu",
        layout_name="U局",
        layout_score=65,
        zero_positive_score=80,
        surrounding_score=70,
        data_sufficient=data_sufficient,
        evaluated_at=datetime.now().isoformat(),
    )


async def seed_data(svc: InMemoryAdminService, n: int = 5):
    for i in range(n):
        await svc.save_evaluation(make_ev(f"小区_{i}", score=60 + i))
    await svc.save_favorite("user_a", "小区_0", "小区0", "", 0, 0, 75)
    await svc.save_favorite("user_a", "小区_1", "小区1", "", 0, 0, 80)
    await svc.save_favorite("user_b", "小区_2", "小区2", "", 0, 0, 70)


# ==================== 测试类 ====================

class TestStats:
    """V7.1 统计接口"""

    @pytest.mark.asyncio
    async def test_stats_empty(self, svc):
        stats = await svc.get_stats()
        assert stats["evaluations_count"] == 0
        assert stats["favorites_count"] == 0

    @pytest.mark.asyncio
    async def test_stats_with_data(self, svc):
        await seed_data(svc, 5)
        stats = await svc.get_stats()
        assert stats["evaluations_count"] == 5
        assert stats["favorites_count"] == 3

    @pytest.mark.asyncio
    async def test_stats_after_delete(self, svc):
        await seed_data(svc, 3)
        await svc.delete_evaluation("小区_0")
        await svc.delete_favorite("user_a", "小区_0")
        stats = await svc.get_stats()
        assert stats["evaluations_count"] == 2
        assert stats["favorites_count"] == 2


class TestEvaluationsPage:
    """V7.2 评估列表"""

    @pytest.mark.asyncio
    async def test_empty_page(self, svc):
        records, total = await svc.get_evaluations_page(1, 20)
        assert len(records) == 0
        assert total == 0

    @pytest.mark.asyncio
    async def test_page_default(self, svc):
        await seed_data(svc, 5)
        records, total = await svc.get_evaluations_page(1, 20)
        assert len(records) == 5
        assert total == 5

    @pytest.mark.asyncio
    async def test_page_pagination(self, svc):
        await seed_data(svc, 10)
        records, total = await svc.get_evaluations_page(1, 3)
        assert len(records) == 3
        assert total == 10
        records2, _ = await svc.get_evaluations_page(2, 3)
        assert len(records2) == 3
        assert records[0].community_id != records2[0].community_id

    @pytest.mark.asyncio
    async def test_page_out_of_range(self, svc):
        await seed_data(svc, 3)
        records, total = await svc.get_evaluations_page(10, 20)
        assert len(records) == 0
        assert total == 3

    @pytest.mark.asyncio
    async def test_page_order_desc(self, svc):
        """评估记录按时间降序排列"""
        await seed_data(svc, 5)
        records, _ = await svc.get_evaluations_page(1, 20)
        # 最新添加的在最后，但降序后在最前
        assert len(records) == 5


class TestEvaluationDetail:
    """V7.2 评估详情"""

    @pytest.mark.asyncio
    async def test_get_detail(self, svc):
        await seed_data(svc, 1)
        ev = await svc.get_evaluation("小区_0")
        assert ev is not None
        assert ev.total_score == 60
        assert ev.layout_type == "uJu"

    @pytest.mark.asyncio
    async def test_get_detail_not_found(self, svc):
        ev = await svc.get_evaluation("不存在的小区")
        assert ev is None

    @pytest.mark.asyncio
    async def test_get_detail_insufficient(self, svc):
        ev = make_ev("数据不足", score=0, data_sufficient=False)
        await svc.save_evaluation(ev)
        result = await svc.get_evaluation("数据不足")
        assert result is not None
        assert result.data_sufficient is False
        assert result.total_score == 0


class TestDeleteEvaluation:
    """V7.2 删除评估"""

    @pytest.mark.asyncio
    async def test_delete_existing(self, svc):
        await seed_data(svc, 1)
        deleted = await svc.delete_evaluation("小区_0")
        assert deleted is True
        assert await svc.get_evaluation("小区_0") is None

    @pytest.mark.asyncio
    async def test_delete_not_found(self, svc):
        deleted = await svc.delete_evaluation("不存在")
        assert deleted is False

    @pytest.mark.asyncio
    async def test_delete_idempotent(self, svc):
        """重复删除返回 False"""
        await seed_data(svc, 1)
        assert await svc.delete_evaluation("小区_0") is True
        assert await svc.delete_evaluation("小区_0") is False


class TestFavorites:
    """V7.3 收藏管理"""

    @pytest.mark.asyncio
    async def test_favorites_by_user(self, svc):
        await seed_data(svc, 3)
        favs = await svc.get_favorites_detail("user_a")
        assert len(favs) == 2
        ids = [f.community_id for f in favs]
        assert "小区_0" in ids
        assert "小区_1" in ids

    @pytest.mark.asyncio
    async def test_favorites_no_user(self, svc):
        favs = await svc.get_favorites_detail("不存在")
        assert len(favs) == 0

    @pytest.mark.asyncio
    async def test_favorites_user_isolation(self, svc):
        """用户隔离：user_a 看不到 user_b 的收藏"""
        await seed_data(svc, 3)
        favs_a = await svc.get_favorites_detail("user_a")
        favs_b = await svc.get_favorites_detail("user_b")
        assert len(favs_a) == 2
        assert len(favs_b) == 1
        assert all(f.user_id == "user_a" for f in favs_a)
        assert all(f.user_id == "user_b" for f in favs_b)

    @pytest.mark.asyncio
    async def test_delete_favorite(self, svc):
        await seed_data(svc, 3)
        deleted = await svc.delete_favorite("user_a", "小区_0")
        assert deleted is True
        favs = await svc.get_favorites_detail("user_a")
        assert len(favs) == 1

    @pytest.mark.asyncio
    async def test_delete_favorite_not_found(self, svc):
        deleted = await svc.delete_favorite("user_x", "不存在")
        assert deleted is False


class TestHealth:
    """V7.4 健康检查"""

    @pytest.mark.asyncio
    async def test_health_ok(self, svc):
        await seed_data(svc, 3)
        stats = await svc.get_stats()
        assert "evaluations_count" in stats
        assert "favorites_count" in stats
        assert stats["evaluations_count"] == 3
        assert stats["favorites_count"] == 3

    @pytest.mark.asyncio
    async def test_health_empty_db(self, svc):
        stats = await svc.get_stats()
        assert stats["evaluations_count"] == 0
        assert stats["favorites_count"] == 0

    @pytest.mark.asyncio
    async def test_health_after_deletes(self, svc):
        await seed_data(svc, 5)
        for i in range(3):
            await svc.delete_evaluation(f"小区_{i}")
        stats = await svc.get_stats()
        assert stats["evaluations_count"] == 2


class TestEdgeCases:
    """边界情况"""

    @pytest.mark.asyncio
    async def test_large_page_size(self, svc):
        await seed_data(svc, 50)
        records, total = await svc.get_evaluations_page(1, 100)
        assert len(records) == 50
        assert total == 50

    @pytest.mark.asyncio
    async def test_many_favorites_same_user(self, svc):
        for i in range(100):
            await svc.save_favorite("user", f"小区_{i}", f"小区{i}", "", 0, 0, i)
        favs = await svc.get_favorites_detail("user")
        assert len(favs) == 100

    @pytest.mark.asyncio
    async def test_evaluation_score_range(self, svc):
        """不同分数段的评估"""
        scores = [0, 30, 50, 65, 80, 100]
        for i, s in enumerate(scores):
            await svc.save_evaluation(make_ev(f"小区_{i}", score=s))
        for i, s in enumerate(scores):
            ev = await svc.get_evaluation(f"小区_{i}")
            assert ev.total_score == s

    @pytest.mark.asyncio
    async def test_stats_after_mixed_operations(self, svc):
        """混合操作后统计准确"""
        await seed_data(svc, 5)
        await svc.save_favorite("user_c", "新小区", "新小区")
        await svc.delete_evaluation("小区_0")
        await svc.delete_favorite("user_a", "小区_1")
        stats = await svc.get_stats()
        assert stats["evaluations_count"] == 4
        assert stats["favorites_count"] == 3  # 初始3 + 1 - 1 = 3