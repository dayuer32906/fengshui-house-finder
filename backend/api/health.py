"""
API 路由：健康检查
==================

GET /api/health
  - 200: { "status": "ok", "amap_configured": true/false, "version": "V6.2" }
  - 503: { "status": "degraded", ... }（高德 Key 缺失时）
"""
import logging
import os

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from backend.data.amap_client import AmapClient

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
async def health():
    amap_key = os.environ.get("AMAP_API_KEY", "")
    amap_configured = bool(amap_key)
    body = {
        "status": "ok" if amap_configured else "degraded",
        "amap_configured": amap_configured,
        "version": "V6.2",
    }
    if not amap_configured:
        return JSONResponse(status_code=503, content=body)
    return body
