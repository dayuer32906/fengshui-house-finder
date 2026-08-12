"""
API 路由：管理后台（V7.x）
=========================

提供管理后台数据查询和操作接口：
- GET  /api/admin/stats          — 系统统计概览
- GET  /api/admin/evaluations    — 分页查询评估记录
- GET  /api/admin/evaluations/{community_id} — 评估详情
- DELETE /api/admin/evaluations/{community_id} — 删除评估记录
- GET  /api/admin/favorites      — 查询收藏记录（可筛选 user_id）
- DELETE /api/admin/favorites/{user_id}/{community_id} — 删除收藏
- GET  /api/admin/health         — 系统健康检查
"""
import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, Query

from backend.interfaces import IDataService
from backend.api.dependencies import get_data_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/stats")
async def get_stats(svc: IDataService = Depends(get_data_service)):
    """系统统计概览（V7.1）"""
    stats = await svc.get_stats()
    return {"status": "ok", "data": stats}


@router.get("/evaluations")
async def get_evaluations(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    svc: IDataService = Depends(get_data_service),
):
    """分页查询评估记录（V7.2）"""
    records, total = await svc.get_evaluations_page(page, page_size)
    return {
        "status": "ok",
        "data": {
            "records": [
                {
                    "community_id": r.community_id,
                    "total_score": r.total_score,
                    "layout_type": r.layout_type,
                    "layout_name": r.layout_name,
                    "layout_score": r.layout_score,
                    "zero_positive_score": r.zero_positive_score,
                    "surrounding_score": r.surrounding_score,
                    "data_sufficient": r.data_sufficient,
                    "has_issue": r.has_issue,
                    "issue_count": len(r.issue_details or []),
                    "bonus_count": len(r.bonus_details or []),
                    "evaluated_at": r.evaluated_at,
                }
                for r in records
            ],
            "total": total,
            "page": page,
            "page_size": page_size,
        },
    }


@router.get("/evaluations/{community_id}")
async def get_evaluation_detail(
    community_id: str,
    svc: IDataService = Depends(get_data_service),
):
    """评估详情（V7.2）"""
    ev = await svc.get_evaluation(community_id)
    if ev is None:
        raise HTTPException(status_code=404, detail="评估记录不存在")
    return {
        "status": "ok",
        "data": {
            "community_id": ev.community_id,
            "total_score": ev.total_score,
            "layout_type": ev.layout_type,
            "layout_name": ev.layout_name,
            "zero_god_direction": ev.zero_god_direction,
            "positive_god_direction": ev.positive_god_direction,
            "layout_score": ev.layout_score,
            "zero_positive_score": ev.zero_positive_score,
            "surrounding_score": ev.surrounding_score,
            "has_issue": ev.has_issue,
            "issue_details": ev.issue_details,
            "bonus_details": ev.bonus_details,
            "data_sufficient": ev.data_sufficient,
            "note": ev.note,
            "evaluated_at": ev.evaluated_at,
        },
    }


@router.delete("/evaluations/{community_id}")
async def delete_evaluation(
    community_id: str,
    svc: IDataService = Depends(get_data_service),
):
    """删除评估记录（V7.2）"""
    deleted = await svc.delete_evaluation(community_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="评估记录不存在")
    return {"status": "ok", "detail": "已删除"}


@router.get("/favorites")
async def get_favorites(
    user_id: Optional[str] = Query(None, description="用户 ID，为空则返回全部"),
    svc: IDataService = Depends(get_data_service),
):
    """查询收藏记录（V7.3）"""
    if user_id:
        details = await svc.get_favorites_detail(user_id)
    else:
        # 无 user_id 时返回全部收藏（遍历所有用户）
        # 这里简化实现：返回一个提示
        return {
            "status": "ok",
            "data": [],
            "note": "请指定 user_id 参数查询特定用户的收藏",
        }

    return {
        "status": "ok",
        "data": [
            {
                "user_id": f.user_id,
                "community_id": f.community_id,
                "community_name": f.community_name,
                "community_address": f.community_address,
                "score": f.score,
                "created_at": f.created_at,
            }
            for f in details
        ],
    }


@router.delete("/favorites/{user_id}/{community_id}")
async def delete_favorite(
    user_id: str,
    community_id: str,
    svc: IDataService = Depends(get_data_service),
):
    """删除收藏记录（V7.3）"""
    deleted = await svc.delete_favorite(user_id, community_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="收藏记录不存在")
    return {"status": "ok", "detail": "已删除"}


@router.get("/health")
async def admin_health(svc: IDataService = Depends(get_data_service)):
    """系统健康检查（V7.4）"""
    try:
        stats = await svc.get_stats()
        db_ok = True
        db_msg = "正常"
    except Exception as e:
        db_ok = False
        db_msg = str(e)
        stats = {}

    return {
        "status": "ok",
        "data": {
            "version": "V6.4",
            "database": {"status": "正常" if db_ok else "异常", "detail": db_msg},
            "evaluations_count": stats.get("evaluations_count", 0),
            "favorites_count": stats.get("favorites_count", 0),
        },
    }