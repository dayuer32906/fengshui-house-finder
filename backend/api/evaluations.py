"""
API 路由：小区与评估
====================

GET  /api/communities             占位（V6.2 暂无小区列表 API）
POST /api/evaluations             提交评估
GET  /api/evaluations/{cid}       获取评估
POST /api/evaluate                触发后端评估（V6.4 新增）
"""
import logging
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field

from backend.interfaces import IDataService, IFengShuiEvaluator, Evaluation, Community, POI
from backend.api.dependencies import get_data_service, get_evaluator

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["evaluations"])


class EvaluationIn(BaseModel):
    community_id: str = Field(..., min_length=1, max_length=128)
    total_score: int = Field(..., ge=0, le=100)
    layout_type: Optional[str] = None
    layout_name: Optional[str] = None
    zero_god_direction: Optional[str] = None
    positive_god_direction: Optional[str] = None
    layout_score: int = Field(0, ge=0, le=100)
    zero_positive_score: int = Field(0, ge=0, le=100)
    surrounding_score: int = Field(0, ge=0, le=100)
    has_issue: bool = False
    issue_details: List[str] = Field(default_factory=list)
    bonus_details: List[str] = Field(default_factory=list)
    data_sufficient: bool = True
    note: str = ""


class POIIn(BaseModel):
    """POI 输入模型（V6.4）"""
    id: str = ""
    name: str = ""
    type: str = ""
    category: str = ""
    lng: float = Field(..., ge=-180, le=180)
    lat: float = Field(..., ge=-90, le=90)
    address: Optional[str] = None
    distance_m: Optional[float] = None


class EvaluateRequest(BaseModel):
    """评估请求（V6.4）"""
    community_id: str = Field(..., min_length=1, max_length=128)
    community_name: str = ""
    community_address: str = ""
    lng: float = Field(..., ge=-180, le=180)
    lat: float = Field(..., ge=-90, le=90)
    pois: List[POIIn] = Field(default_factory=list)


def _to_evaluation(p: EvaluationIn) -> Evaluation:
    return Evaluation(
        community_id=p.community_id,
        total_score=p.total_score,
        layout_type=p.layout_type,
        layout_name=p.layout_name,
        zero_god_direction=p.zero_god_direction,
        positive_god_direction=p.positive_god_direction,
        layout_score=p.layout_score,
        zero_positive_score=p.zero_positive_score,
        surrounding_score=p.surrounding_score,
        has_issue=p.has_issue,
        issue_details=list(p.issue_details),
        bonus_details=list(p.bonus_details),
        data_sufficient=p.data_sufficient,
        note=p.note,
        evaluated_at=datetime.now().isoformat(),
    )


def _poi_in_to_poi(p: POIIn) -> POI:
    return POI(
        id=p.id,
        name=p.name,
        type=p.type,
        category=p.category,
        lng=p.lng,
        lat=p.lat,
        address=p.address,
        distance_m=p.distance_m,
    )


def _evaluation_to_dict(ev: Evaluation) -> dict:
    return {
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
    }


@router.post("/evaluations")
async def save_evaluation(
    payload: EvaluationIn,
    svc: IDataService = Depends(get_data_service),
):
    await svc.save_evaluation(_to_evaluation(payload))
    return {"status": "ok", "community_id": payload.community_id}


@router.get("/evaluations/{community_id}")
async def get_evaluation(
    community_id: str,
    svc: IDataService = Depends(get_data_service),
):
    ev = await svc.get_evaluation(community_id)
    if ev is None:
        raise HTTPException(status_code=404, detail="EVALUATION_NOT_FOUND")
    return _evaluation_to_dict(ev)


@router.post("/evaluate")
async def trigger_evaluation(
    req: EvaluateRequest,
    evaluator: IFengShuiEvaluator = Depends(get_evaluator),
    svc: IDataService = Depends(get_data_service),
):
    """触发后端评估（V6.4）

    接收小区坐标 + POI 列表，运行后端评估器并保存结果。
    """
    community = Community(
        id=req.community_id,
        name=req.community_name,
        address=req.community_address,
        lng=req.lng,
        lat=req.lat,
    )
    pois = [_poi_in_to_poi(p) for p in req.pois]

    # 运行评估器
    ev = await evaluator.evaluate(community, pois)

    # 保存到数据库
    await svc.save_evaluation(ev)

    resp = _evaluation_to_dict(ev)
    resp["status"] = "ok"
    return resp