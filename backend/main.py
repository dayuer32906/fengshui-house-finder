"""
风水找房 - FastAPI 应用入口（V6.3）
===================================

启动：
  python -m uvicorn backend.main:app --port 8766

特性：
  - CORS 开启（前端 8765 跨域调用）
  - /api 前缀统一
  - lifespan 启动时初始化 SQLite（建库 + 建表）
  - 启动日志显示已注册的端点
"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.api import health, poi, evaluations, favorites
from backend.api.dependencies import init_data_service, close_data_service

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("backend.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 启动：初始化 SQLite 数据服务
    await init_data_service()
    # 打印已注册路由
    routes = sorted({f"{r.path} [{','.join(r.methods)}]" for r in app.routes if hasattr(r, "methods")})
    logger.info("=" * 60)
    logger.info("风水找房后端 V6.4 已启动")
    logger.info("已注册路由:")
    for r in routes:
        logger.info("  " + r)
    logger.info("=" * 60)
    yield
    # 关闭：释放 SQLite 连接
    await close_data_service()


def create_app() -> FastAPI:
    app = FastAPI(
        title="风水找房后端",
        version="V6.4",
        description="V6.4 - FastAPI + SQLite + 收藏夹 + 评估器后端化 + 管理后台(V7.x)",
        lifespan=lifespan,
    )

    # CORS（前端 8765 端口跨域调用）
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # 注册路由
    app.include_router(health.router)
    app.include_router(poi.router)
    app.include_router(evaluations.router)
    app.include_router(favorites.router)
    # V7.x 管理后台（延迟导入避免循环引用）
    from backend.api import admin
    app.include_router(admin.router)

    return app


app = create_app()
