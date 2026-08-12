"""
API 路由：POI 搜索
==================

POST /api/poi/search
  body: { "type": "roads"|"water"|"buildings", "lng": float, "lat": float, "radius_m": int }
  resp: { "pois": [{ id, name, type, category, lng, lat, address, distance_m }, ...] }
"""
import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field, field_validator

from backend.interfaces import IDataSource
from backend.services.amap_service import KEYWORDS, AmapDataSource
from backend.api.dependencies import get_data_source

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/poi", tags=["poi"])


class POISearchRequest(BaseModel):
    type: str = Field(..., description="roads | water | buildings")
    lng: float = Field(..., ge=-180, le=180)
    lat: float = Field(..., ge=-90, le=90)
    radius_m: int = Field(1000, ge=1, le=5000)

    @field_validator("type")
    @classmethod
    def _validate_type(cls, v: str) -> str:
        v = v.strip().lower()
        if v not in KEYWORDS:
            raise ValueError(f"type 必须是 {list(KEYWORDS.keys())} 之一")
        return v


@router.post("/search")
async def search_poi(
    req: POISearchRequest,
    ds: IDataSource = Depends(get_data_source),
):
    keywords = KEYWORDS[req.type]
    pois = await ds.search_around(req.lng, req.lat, req.radius_m, keywords)
    return {
        "pois": [
            {
                "id": p.id,
                "name": p.name,
                "type": p.type,
                "category": p.category,
                "lng": p.lng,
                "lat": p.lat,
                "address": p.address,
                "distance_m": p.distance_m,
            }
            for p in pois
        ]
    }
