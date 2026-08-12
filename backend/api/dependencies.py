"""
依赖注入容器（V6.3）
====================

V6.3 阶段：
- SqliteDataService 通过 lifespan 管理的 SqliteStore 单例注入
- 启动时自动 init_db()
- 测试时可通过 override 替换为 InMemoryDataService
"""
import logging
import os
from functools import lru_cache
from typing import Optional

from backend.interfaces import IDataSource, IDataService, IFengShuiEvaluator
from backend.data.amap_client import AmapClient
from backend.data.sqlite_store import SqliteStore
from backend.services.amap_service import AmapDataSource, CacheService
from backend.services.sqlite_data_service import SqliteDataService
from backend.services.real_fengshui_evaluator import RealFengShuiEvaluator

logger = logging.getLogger(__name__)


# 数据服务单例（启动时初始化）
_store: Optional[SqliteStore] = None
_data_service: Optional[IDataService] = None


def get_db_path() -> str:
    """数据库文件路径，可通过环境变量覆盖（用于测试）"""
    return os.environ.get(
        "FENGSHUI_DB_PATH",
        os.path.join(
            os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
            "backend", "data", "fengshui.db",
        ),
    )


async def init_data_service() -> IDataService:
    """启动时调用：建库 + 建表 + 返回单例"""
    global _store, _data_service
    db_path = get_db_path()
    _store = SqliteStore(db_path=db_path)
    await _store.connect()
    await _store.init_db()
    _data_service = SqliteDataService(store=_store)
    logger.info(f"[Dependencies] SqliteDataService 已就绪: {db_path}")
    return _data_service


async def close_data_service() -> None:
    """关闭时调用"""
    global _store, _data_service
    if _store is not None:
        await _store.close()
        _store = None
        _data_service = None
        logger.info("[Dependencies] SqliteDataService 已关闭")


def get_data_source() -> IDataSource:
    """高德数据源单例"""
    return AmapDataSource(client=AmapClient())


def get_data_service() -> IDataService:
    """数据服务单例（lifespan 已初始化）"""
    if _data_service is None:
        raise RuntimeError("DataService 未初始化（请先调用 init_data_service）")
    return _data_service


# 评估器单例（V6.4）
_evaluator: Optional[IFengShuiEvaluator] = None


def get_evaluator() -> IFengShuiEvaluator:
    """风水评估器单例（V6.4）"""
    global _evaluator
    if _evaluator is None:
        _evaluator = RealFengShuiEvaluator()
    return _evaluator


# 测试用：允许注入 InMemoryDataService 替代 SQLite
def override_data_service_for_test(svc: IDataService) -> None:
    global _data_service
    _data_service = svc
