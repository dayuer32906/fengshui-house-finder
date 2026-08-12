"""
SQLite 持久层（V6.3）
======================

设计原则：
  1. 单一连接 + WAL 模式（write-ahead logging，读写并发不阻塞）
  2. 自动建表（应用启动时调用 init_db）
  3. 异常友好：捕获 sqlite3.Error 并抛 DataStoreError
  4. 数据库文件位置：backend/data/fengshui.db（首次运行自动创建）
  5. 同步底层 sqlite3 异步封装（aiosqlite）

性能：
  - 单条 INSERT < 5ms（万行以下规模）
  - WAL 模式下 SELECT 不会被 INSERT 阻塞
  - 适合本项目规模（< 10 万条评估 + < 1 万条收藏）
"""
import json
import logging
import os
from typing import List, Optional

import aiosqlite

from backend.interfaces import Evaluation, FavoriteEntry

logger = logging.getLogger(__name__)

DEFAULT_DB_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "backend", "data", "fengshui.db",
)


class DataStoreError(Exception):
    """SQLite 存储层错误基类"""
    pass


# ==================== Schema 定义 ====================

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS evaluations (
    community_id           TEXT PRIMARY KEY,
    total_score            INTEGER NOT NULL DEFAULT 0,
    layout_type            TEXT,
    layout_name            TEXT,
    zero_god_direction     TEXT,
    positive_god_direction TEXT,
    layout_score           INTEGER NOT NULL DEFAULT 0,
    zero_positive_score    INTEGER NOT NULL DEFAULT 0,
    surrounding_score      INTEGER NOT NULL DEFAULT 0,
    has_issue              INTEGER NOT NULL DEFAULT 0,
    issue_details          TEXT NOT NULL DEFAULT '[]',
    bonus_details          TEXT NOT NULL DEFAULT '[]',
    data_sufficient        INTEGER NOT NULL DEFAULT 0,
    note                   TEXT NOT NULL DEFAULT '',
    evaluated_at           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS favorites (
    user_id          TEXT NOT NULL,
    community_id     TEXT NOT NULL,
    community_name   TEXT NOT NULL DEFAULT '',
    community_address TEXT NOT NULL DEFAULT '',
    community_lng    REAL NOT NULL DEFAULT 0,
    community_lat    REAL NOT NULL DEFAULT 0,
    score            INTEGER NOT NULL DEFAULT 0,
    created_at       TEXT NOT NULL,
    PRIMARY KEY (user_id, community_id)
);

CREATE INDEX IF NOT EXISTS idx_favorites_user ON favorites(user_id);
CREATE INDEX IF NOT EXISTS idx_evaluations_evaluated_at ON evaluations(evaluated_at);
"""


class SqliteStore:
    """SQLite 异步存储层（薄封装）"""

    def __init__(self, db_path: str = DEFAULT_DB_PATH):
        self.db_path = db_path
        self._conn: Optional[aiosqlite.Connection] = None

    async def connect(self) -> None:
        """打开连接 + 启用 WAL 模式 + 应用 PRAGMA"""
        os.makedirs(os.path.dirname(self.db_path), exist_ok=True)
        self._conn = await aiosqlite.connect(self.db_path)
        await self._conn.execute("PRAGMA journal_mode=WAL")
        await self._conn.execute("PRAGMA synchronous=NORMAL")
        await self._conn.execute("PRAGMA foreign_keys=ON")
        await self._conn.execute("PRAGMA busy_timeout=5000")
        await self._conn.commit()
        logger.info(f"[SqliteStore] 已连接: {self.db_path} (WAL 模式)")

    async def init_db(self) -> None:
        """应用 schema（首次运行）"""
        if self._conn is None:
            await self.connect()
        await self._conn.executescript(SCHEMA_SQL)
        await self._conn.commit()
        logger.info("[SqliteStore] schema 已应用")

    async def close(self) -> None:
        if self._conn is not None:
            await self._conn.close()
            self._conn = None

    @property
    def conn(self) -> aiosqlite.Connection:
        if self._conn is None:
            raise DataStoreError("SqliteStore 未连接，请先调用 connect()")
        return self._conn

    # ==================== Evaluation ====================

    async def upsert_evaluation(self, ev: Evaluation) -> None:
        try:
            await self.conn.execute(
                """
                INSERT INTO evaluations (
                    community_id, total_score, layout_type, layout_name,
                    zero_god_direction, positive_god_direction,
                    layout_score, zero_positive_score, surrounding_score,
                    has_issue, issue_details, bonus_details,
                    data_sufficient, note, evaluated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(community_id) DO UPDATE SET
                    total_score = excluded.total_score,
                    layout_type = excluded.layout_type,
                    layout_name = excluded.layout_name,
                    zero_god_direction = excluded.zero_god_direction,
                    positive_god_direction = excluded.positive_god_direction,
                    layout_score = excluded.layout_score,
                    zero_positive_score = excluded.zero_positive_score,
                    surrounding_score = excluded.surrounding_score,
                    has_issue = excluded.has_issue,
                    issue_details = excluded.issue_details,
                    bonus_details = excluded.bonus_details,
                    data_sufficient = excluded.data_sufficient,
                    note = excluded.note,
                    evaluated_at = excluded.evaluated_at
                """,
                (
                    ev.community_id, ev.total_score, ev.layout_type, ev.layout_name,
                    ev.zero_god_direction, ev.positive_god_direction,
                    ev.layout_score, ev.zero_positive_score, ev.surrounding_score,
                    1 if ev.has_issue else 0,
                    json.dumps(ev.issue_details, ensure_ascii=False),
                    json.dumps(ev.bonus_details, ensure_ascii=False),
                    1 if ev.data_sufficient else 0,
                    ev.note, ev.evaluated_at,
                ),
            )
            await self.conn.commit()
        except aiosqlite.Error as e:
            raise DataStoreError(f"save_evaluation 失败: {e}")

    async def get_evaluation(self, community_id: str) -> Optional[Evaluation]:
        try:
            async with self.conn.execute(
                """
                SELECT community_id, total_score, layout_type, layout_name,
                       zero_god_direction, positive_god_direction,
                       layout_score, zero_positive_score, surrounding_score,
                       has_issue, issue_details, bonus_details,
                       data_sufficient, note, evaluated_at
                FROM evaluations WHERE community_id = ?
                """,
                (community_id,),
            ) as cur:
                row = await cur.fetchone()
            if row is None:
                return None
            return Evaluation(
                community_id=row[0],
                total_score=row[1],
                layout_type=row[2],
                layout_name=row[3],
                zero_god_direction=row[4],
                positive_god_direction=row[5],
                layout_score=row[6],
                zero_positive_score=row[7],
                surrounding_score=row[8],
                has_issue=bool(row[9]),
                issue_details=json.loads(row[10] or "[]"),
                bonus_details=json.loads(row[11] or "[]"),
                data_sufficient=bool(row[12]),
                note=row[13] or "",
                evaluated_at=row[14],
            )
        except aiosqlite.Error as e:
            raise DataStoreError(f"get_evaluation 失败: {e}")

    # ==================== Favorites ====================

    async def upsert_favorite(self, entry: FavoriteEntry) -> None:
        try:
            await self.conn.execute(
                """
                INSERT INTO favorites (
                    user_id, community_id, community_name, community_address,
                    community_lng, community_lat, score, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, community_id) DO UPDATE SET
                    community_name = excluded.community_name,
                    community_address = excluded.community_address,
                    community_lng = excluded.community_lng,
                    community_lat = excluded.community_lat,
                    score = excluded.score
                """,
                (
                    entry.user_id, entry.community_id, entry.community_name,
                    entry.community_address, entry.community_lng, entry.community_lat,
                    entry.score, entry.created_at,
                ),
            )
            await self.conn.commit()
        except aiosqlite.Error as e:
            raise DataStoreError(f"upsert_favorite 失败: {e}")

    async def get_favorite_ids(self, user_id: str) -> List[str]:
        try:
            async with self.conn.execute(
                "SELECT community_id FROM favorites WHERE user_id = ? ORDER BY created_at DESC",
                (user_id,),
            ) as cur:
                rows = await cur.fetchall()
            return [r[0] for r in rows]
        except aiosqlite.Error as e:
            raise DataStoreError(f"get_favorite_ids 失败: {e}")

    async def get_favorites_detail(self, user_id: str) -> List[FavoriteEntry]:
        try:
            async with self.conn.execute(
                """
                SELECT user_id, community_id, community_name, community_address,
                       community_lng, community_lat, score, created_at
                FROM favorites WHERE user_id = ? ORDER BY created_at DESC
                """,
                (user_id,),
            ) as cur:
                rows = await cur.fetchall()
            return [
                FavoriteEntry(
                    user_id=r[0], community_id=r[1], community_name=r[2] or "",
                    community_address=r[3] or "", community_lng=r[4], community_lat=r[5],
                    score=r[6], created_at=r[7],
                )
                for r in rows
            ]
        except aiosqlite.Error as e:
            raise DataStoreError(f"get_favorites_detail 失败: {e}")

    async def delete_favorite(self, user_id: str, community_id: str) -> bool:
        try:
            cur = await self.conn.execute(
                "DELETE FROM favorites WHERE user_id = ? AND community_id = ?",
                (user_id, community_id),
            )
            await self.conn.commit()
            return cur.rowcount > 0
        except aiosqlite.Error as e:
            raise DataStoreError(f"delete_favorite 失败: {e}")

    # ==================== V7.x 管理后台 ====================

    async def get_evaluations_page(self, page: int, page_size: int) -> tuple[List[Evaluation], int]:
        """分页查询评估记录"""
        try:
            # 获取总数
            async with self.conn.execute("SELECT COUNT(*) FROM evaluations") as cur:
                total = (await cur.fetchone())[0]
            # 分页查询
            offset = (page - 1) * page_size
            async with self.conn.execute(
                """
                SELECT community_id, total_score, layout_type, layout_name,
                       zero_god_direction, positive_god_direction,
                       layout_score, zero_positive_score, surrounding_score,
                       has_issue, issue_details, bonus_details,
                       data_sufficient, note, evaluated_at
                FROM evaluations ORDER BY evaluated_at DESC LIMIT ? OFFSET ?
                """,
                (page_size, offset),
            ) as cur:
                rows = await cur.fetchall()
            records = [
                Evaluation(
                    community_id=r[0], total_score=r[1], layout_type=r[2],
                    layout_name=r[3], zero_god_direction=r[4],
                    positive_god_direction=r[5], layout_score=r[6],
                    zero_positive_score=r[7], surrounding_score=r[8],
                    has_issue=bool(r[9]), issue_details=json.loads(r[10] or "[]"),
                    bonus_details=json.loads(r[11] or "[]"),
                    data_sufficient=bool(r[12]), note=r[13] or "", evaluated_at=r[14],
                )
                for r in rows
            ]
            return records, total
        except aiosqlite.Error as e:
            raise DataStoreError(f"get_evaluations_page 失败: {e}")

    async def get_evaluations_count(self) -> int:
        try:
            async with self.conn.execute("SELECT COUNT(*) FROM evaluations") as cur:
                return (await cur.fetchone())[0]
        except aiosqlite.Error as e:
            raise DataStoreError(f"get_evaluations_count 失败: {e}")

    async def get_favorites_count(self) -> int:
        try:
            async with self.conn.execute("SELECT COUNT(*) FROM favorites") as cur:
                return (await cur.fetchone())[0]
        except aiosqlite.Error as e:
            raise DataStoreError(f"get_favorites_count 失败: {e}")

    async def delete_evaluation(self, community_id: str) -> bool:
        try:
            cur = await self.conn.execute(
                "DELETE FROM evaluations WHERE community_id = ?",
                (community_id,),
            )
            await self.conn.commit()
            return cur.rowcount > 0
        except aiosqlite.Error as e:
            raise DataStoreError(f"delete_evaluation 失败: {e}")
