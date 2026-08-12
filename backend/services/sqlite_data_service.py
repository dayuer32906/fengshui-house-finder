"""
SqliteDataService（V6.3）
==========================

实现 IDataService，委托给 SqliteStore。
V6.2 的 InMemoryDataService 在 dependencies.py 中被替换为本实现。
"""
import logging
from datetime import datetime
from typing import List, Optional, Tuple

from backend.interfaces import IDataService, Evaluation, FavoriteEntry
from backend.data.sqlite_store import SqliteStore

logger = logging.getLogger(__name__)


class SqliteDataService(IDataService):
    """SQLite 版数据服务（V6.3+ 默认实现）"""

    def __init__(self, store: SqliteStore):
        self.store = store

    async def save_evaluation(self, evaluation: Evaluation) -> None:
        await self.store.upsert_evaluation(evaluation)

    async def get_evaluation(self, community_id: str) -> Optional[Evaluation]:
        return await self.store.get_evaluation(community_id)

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
        entry = FavoriteEntry(
            user_id=user_id,
            community_id=community_id,
            community_name=community_name,
            community_address=community_address,
            community_lng=community_lng,
            community_lat=community_lat,
            score=score,
            created_at=datetime.now().isoformat(),
        )
        await self.store.upsert_favorite(entry)

    async def get_favorites(self, user_id: str) -> List[str]:
        return await self.store.get_favorite_ids(user_id)

    async def get_favorites_detail(self, user_id: str) -> List[FavoriteEntry]:
        return await self.store.get_favorites_detail(user_id)

    async def delete_favorite(self, user_id: str, community_id: str) -> bool:
        return await self.store.delete_favorite(user_id, community_id)

    # ==================== V7.x 管理后台 ====================

    async def get_evaluations_page(self, page: int = 1, page_size: int = 20) -> Tuple[List[Evaluation], int]:
        return await self.store.get_evaluations_page(page, page_size)

    async def get_stats(self) -> dict:
        ev_count = await self.store.get_evaluations_count()
        fav_count = await self.store.get_favorites_count()
        return {"evaluations_count": ev_count, "favorites_count": fav_count}

    async def delete_evaluation(self, community_id: str) -> bool:
        return await self.store.delete_evaluation(community_id)
