"""
高德 REST API 客户端（V6.2）
================================

封装 V5/place/around 接口，对外暴露异步 search_around 方法。
设计原则：
  1. 单一职责：只做 HTTP 请求与响应解析，不做缓存/配额（由 service 层负责）
  2. 8s 超时：与前端 POIService 保持一致
  3. 异常分级：网络异常 / API 业务错误 / 配额超限 分别抛不同异常
  4. 配置注入：API Key 通过构造函数注入，便于测试时 mock
"""
import os
import logging
from typing import List, Optional

import httpx

from backend.interfaces import POI

logger = logging.getLogger(__name__)

AMAP_BASE_URL = "https://restapi.amap.com/v5/place/around"
DEFAULT_TIMEOUT_S = 8.0
DEFAULT_OFFSET = 25


class AmapApiError(Exception):
    """高德 API 业务错误（如 status=0, info=INVALID_USER_KEY）"""
    def __init__(self, info: str, status: str = "0"):
        super().__init__(f"高德API错误(status={status}): {info}")
        self.info = info
        self.status = status


class AmapQuotaExceeded(AmapApiError):
    """高德 API 配额超限（CUQPS_HAS_EXCEEDED_THE_LIMIT）"""
    pass


class AmapClient:
    """高德 REST API 异步客户端"""

    def __init__(self, api_key: Optional[str] = None, timeout_s: float = DEFAULT_TIMEOUT_S):
        self.api_key = api_key or os.environ.get("AMAP_API_KEY", "")
        self.timeout_s = timeout_s
        if not self.api_key:
            logger.warning("[AmapClient] 未设置 AMAP_API_KEY（环境变量或构造函数参数）")

    async def search_around(
        self,
        lng: float,
        lat: float,
        radius_m: int = 1000,
        keywords: Optional[List[str]] = None,
    ) -> List[POI]:
        """在 (lng, lat) 中心 radius_m 米范围内搜索 POI

        Args:
            lng: 经度
            lat: 纬度
            radius_m: 半径（米）
            keywords: 高德搜索关键词列表（如 ["道路", "公路"]）

        Returns:
            POI 列表

        Raises:
            AmapQuotaExceeded: 配额超限
            AmapApiError: 其他高德业务错误
            httpx.HTTPError: 网络错误
        """
        if not self.api_key:
            raise AmapApiError("MISSING_API_KEY", "0")

        if not keywords:
            keywords = []

        params = {
            "location": f"{lng},{lat}",
            "keywords": "|".join(keywords),
            "radius": str(radius_m),
            "offset": str(DEFAULT_OFFSET),
            "extensions": "all",
            "key": self.api_key,
        }

        try:
            async with httpx.AsyncClient(timeout=self.timeout_s) as client:
                resp = await client.get(AMAP_BASE_URL, params=params)
                resp.raise_for_status()
                data = resp.json()
        except httpx.HTTPError as e:
            logger.error(f"[AmapClient] 网络异常: {e}")
            raise

        if data.get("status") != "1":
            info = data.get("info", "UNKNOWN")
            if "QUOTA" in info.upper() or "LIMIT" in info.upper():
                raise AmapQuotaExceeded(info, data.get("status", "0"))
            raise AmapApiError(info, data.get("status", "0"))

        pois = []
        for raw in data.get("pois") or []:
            loc = (raw.get("location") or "").split(",")
            if len(loc) < 2:
                continue
            try:
                poi_lng = float(loc[0])
                poi_lat = float(loc[1])
            except ValueError:
                continue
            pois.append(POI(
                id=raw.get("id", ""),
                name=raw.get("name", ""),
                type=raw.get("type", ""),
                category=raw.get("category", ""),
                lng=poi_lng,
                lat=poi_lat,
                address=raw.get("address"),
                distance_m=float(raw["distance"]) if raw.get("distance") else None,
            ))
        return pois
