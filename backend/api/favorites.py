"""
API 路由：收藏夹
==================

GET    /api/favorites?user_id=default        获取用户所有收藏（含元数据）
POST   /api/favorites                        添加收藏
DELETE /api/favorites/{community_id}         移除收藏
GET    /api/favorites/ids?user_id=default    获取用户所有收藏的 ID 列表
"""
import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, Query
from pydantic import BaseModel, Field

from backend.interfaces import IDataService
from backend.api.dependencies import get_data_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/favorites", tags=["favorites"])

DEFAULT_USER_ID = "default"


# ==================== 请求/响应模型 ====================

class FavoriteCreate(BaseModel):
    user_id: str = Field(DEFAULT_USER_ID, min_length=1, max_length=64)
    community_id: str = Field(..., min_length=1, max_length=128)
    community_name: str = Field("", max_length=200)
    community_address: str = Field("", max_length=300)
    community_lng: float = Field(0.0, ge=-180, le=180)
    community_lat: float = Field(0.0, ge=-90, le=90)
    score: int = Field(0, ge=0, le=100)


# ==================== 端点 ====================

@router.get("/ids")
async def list_favorite_ids(
    user_id: str = Query(DEFAULT_USER_ID, min_length=1, max_length=64),
    svc: IDataService = Depends(get_data_service),
):
    """获取用户所有收藏的 community_id 列表（仅 ID，不含元数据）"""
    ids = await svc.get_favorites(user_id)
    return {"user_id": user_id, "community_ids": ids, "count": len(ids)}


@router.get("")
async def list_favorites(
    user_id: str = Query(DEFAULT_USER_ID, min_length=1, max_length=64),
    svc: IDataService = Depends(get_data_service),
):
    """获取用户所有收藏（含元数据）"""
    entries = await svc.get_favorites_detail(user_id)
    return {
        "user_id": user_id,
        "count": len(entries),
        "favorites": [
            {
                "community_id": e.community_id,
                "community_name": e.community_name,
                "community_address": e.community_address,
                "community_lng": e.community_lng,
                "community_lat": e.community_lat,
                "score": e.score,
                "created_at": e.created_at,
            }
            for e in entries
        ],
    }


@router.post("")
async def add_favorite(
    payload: FavoriteCreate,
    svc: IDataService = Depends(get_data_service),
):
    """添加 / 更新收藏"""
    await svc.save_favorite(
        user_id=payload.user_id,
        community_id=payload.community_id,
        community_name=payload.community_name,
        community_address=payload.community_address,
        community_lng=payload.community_lng,
        community_lat=payload.community_lat,
        score=payload.score,
    )
    return {
        "status": "ok",
        "user_id": payload.user_id,
        "community_id": payload.community_id,
    }


@router.delete("/{community_id}")
async def remove_favorite(
    community_id: str,
    user_id: str = Query(DEFAULT_USER_ID, min_length=1, max_length=64),
    svc: IDataService = Depends(get_data_service),
):
    """移除收藏"""
    deleted = await svc.delete_favorite(user_id, community_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="FAVORITE_NOT_FOUND")
    return {
        "status": "ok",
        "user_id": user_id,
        "community_id": community_id,
        "deleted": True,
    }
