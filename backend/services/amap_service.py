"""
服务层：数据源 + 缓存 + 持久化（V6.2 阶段）
============================================

AmapDataSource
--------------
- 实现 IDataSource.search_around
- 接受 AmapClient 注入（依赖倒置）
- 内部用 CacheService 做 30 分钟 TTL 缓存

InMemoryDataService
-------------------
- 实现 IDataService（save_evaluation / get_evaluation / save_favorite / get_favorites）
- V6.2 用 dict，V6.3 迁 SQLite（接口不变）

CacheService
------------
- 简单 TTL 缓存，键为 (lng,lat,radius_m,type)
- 30 分钟过期
"""
import time
import logging
from typing import List, Optional, Dict, Any

from backend.interfaces import IDataSource, IDataService, POI, Evaluation, Community
from backend.data.amap_client import AmapClient, AmapApiError

logger = logging.getLogger(__name__)

CACHE_TTL_S = 30 * 60  # 30 分钟
KEYWORDS = {
    "roads": ["道路", "公路", "大道", "街", "路", "快速路", "高架"],
    "water": ["河", "湖", "江", "水"],
    "buildings": ["小区", "住宅", "大厦", "楼", "商务楼", "商务住宅", "公寓", "花园"],
}


class CacheService:
    """TTL 内存缓存"""

    def __init__(self, ttl_s: int = CACHE_TTL_S):
        self.ttl_s = ttl_s
        self._store: Dict[str, tuple] = {}  # key -> (timestamp, data)

    def _make_key(self, type_: str, lng: float, lat: float, radius_m: int) -> str:
        # 与前端 POIService 保持一致：5 位小数
        return f"poi:{type_}:{lng:.5f},{lat:.5f}:{radius_m}"

    def get(self, type_: str, lng: float, lat: float, radius_m: int) -> Optional[List[POI]]:
        key = self._make_key(type_, lng, lat, radius_m)
        entry = self._store.get(key)
        if entry is None:
            return None
        ts, data = entry
        if time.time() - ts > self.ttl_s:
            del self._store[key]
            return None
        return data

    def set(self, type_: str, lng: float, lat: float, radius_m: int, data: List[POI]) -> None:
        key = self._make_key(type_, lng, lat, radius_m)
        self._store[key] = (time.time(), data)

    def clear(self) -> None:
        self._store.clear()


class AmapDataSource(IDataSource):
    """高德 POI 数据源（实现 IDataSource）"""

    def __init__(self, client: AmapClient, cache: Optional[CacheService] = None):
        self.client = client
        self.cache = cache or CacheService()

    async def search_around(
        self, lng: float, lat: float, radius_m: int, keywords: List[str]
    ) -> List[POI]:
        type_ = self._infer_type(keywords)
        cached = self.cache.get(type_, lng, lat, radius_m)
        if cached is not None:
            logger.info(f"[AmapDataSource] 缓存命中: {type_} ({lng},{lat})")
            return cached
        try:
            pois = await self.client.search_around(lng, lat, radius_m, keywords)
        except AmapApiError as e:
            logger.warning(f"[AmapDataSource] 搜索失败: {e}")
            return []
        self.cache.set(type_, lng, lat, radius_m, pois)
        return pois

    async def get_community_detail(self, community_id: str) -> Optional[Community]:
        """V6.2 占位：暂无真实小区详情 API，后续接入"""
        return None

    @staticmethod
    def _infer_type(keywords: List[str]) -> str:
        for t, kws in KEYWORDS.items():
            if any(k in keywords for k in kws):
                return t
        return "other"


class InMemoryDataService(IDataService):
    """内存版数据服务（V6.2 阶段，V6.3+ 保留作为测试 fallback）"""

    def __init__(self):
        self._evaluations: Dict[str, Evaluation] = {}
        self._favorites: Dict[str, Dict[str, "FavoriteEntry"]] = {}

    async def save_evaluation(self, evaluation: Evaluation) -> None:
        self._evaluations[evaluation.community_id] = evaluation

    async def get_evaluation(self, community_id: str) -> Optional[Evaluation]:
        return self._evaluations.get(community_id)

    async def save_favorite(
        self,
        user_id: str,
        community_id: str,
        community_name: str = "",
        community_address: str = "",
        community_lng: float = 0.0,
        community_lat: float = 0.0,
        score: int = 0,
    ) -> None:
        from backend.interfaces import FavoriteEntry
        from datetime import datetime
        d = self._favorites.setdefault(user_id, {})
        d[community_id] = FavoriteEntry(
            user_id=user_id, community_id=community_id,
            community_name=community_name, community_address=community_address,
            community_lng=community_lng, community_lat=community_lat,
            score=score, created_at=datetime.now().isoformat(),
        )

    async def get_favorites(self, user_id: str) -> List[str]:
        d = self._favorites.get(user_id, {})
        return [e.community_id for e in sorted(d.values(), key=lambda e: e.created_at, reverse=True)]

    async def get_favorites_detail(self, user_id: str) -> List["FavoriteEntry"]:
        d = self._favorites.get(user_id, {})
        return sorted(d.values(), key=lambda e: e.created_at, reverse=True)

    async def delete_favorite(self, user_id: str, community_id: str) -> bool:
        d = self._favorites.get(user_id, {})
        if community_id in d:
            del d[community_id]
            return True
        return False

    # ==================== V7.x 管理后台接口 ====================

    async def get_evaluations_page(self, page: int = 1, page_size: int = 20) -> tuple:
        records = sorted(self._evaluations.values(), key=lambda x: x.evaluated_at, reverse=True)
        total = len(records)
        offset = (page - 1) * page_size
        return records[offset:offset + page_size], total

    async def get_stats(self) -> dict:
        ev_count = len(self._evaluations)
        fav_count = sum(len(v) for v in self._favorites.values())
        return {"evaluations_count": ev_count, "favorites_count": fav_count}

    async def delete_evaluation(self, community_id: str) -> bool:
        if community_id in self._evaluations:
            del self._evaluations[community_id]
            return True
        return False
