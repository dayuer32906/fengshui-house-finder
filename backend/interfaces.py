"""
风水找房 - 后端抽象接口定义
================================
版本: V6.0（占位，V6.1 开始实现）
日期: 2026-08-12

说明
----
本文件定义后端核心抽象接口，供：
- V6.1 高德 POI 数据源实现
- V6.1 FengShuiEngine 评估器实现
- V6.1 SQLite 持久层实现

所有前端调用必须经由这些接口，**严禁**前端直接调高德 API 或 SQLite。
"""

from abc import ABC, abstractmethod
from typing import List, Optional, Dict, Any
from dataclasses import dataclass, field
from datetime import datetime


# ==================== 数据模型 ====================

@dataclass
class POI:
    """高德 POI（兴趣点）"""
    id: str
    name: str
    type: str  # 道路/水系/建筑/公园/学校/医院 等
    category: str
    lng: float
    lat: float
    address: Optional[str] = None
    distance_m: Optional[float] = None  # 距查询中心的距离


@dataclass
class Community:
    """小区（楼盘）数据"""
    id: str
    name: str
    address: str
    lng: float
    lat: float
    type: str = "住宅"  # 住宅/商务住宅/别墅 等
    buildings: List['Building'] = field(default_factory=list)


@dataclass
class Building:
    """楼栋（用于 U/L/两仪/四象 布局判断）"""
    id: str
    lng: float
    lat: float
    height_m: Optional[float] = None
    floors: Optional[int] = None
    orientation_deg: Optional[float] = None  # 楼栋主朝向角度


@dataclass
class Evaluation:
    """风水评估结果"""
    community_id: str
    total_score: int
    layout_type: Optional[str] = None  # uJu / lJuQingLong / lJuBaiHu / liangYi / siXiang / baGua
    layout_name: Optional[str] = None
    zero_god_direction: Optional[str] = None  # 东/东南/西南/北
    positive_god_direction: Optional[str] = None
    layout_score: int = 0
    zero_positive_score: int = 0
    surrounding_score: int = 0
    has_issue: bool = False
    issue_details: List[str] = field(default_factory=list)
    bonus_details: List[str] = field(default_factory=list)
    data_sufficient: bool = False  # 是否数据充分（POI 数为 0 时 = False）
    note: str = ""  # 数据不足时的提示
    evaluated_at: str = field(default_factory=lambda: datetime.now().isoformat())


@dataclass
class FavoriteEntry:
    """收藏夹条目（V6.3 新增，含小区元数据）"""
    user_id: str
    community_id: str
    community_name: str = ""
    community_address: str = ""
    community_lng: float = 0.0
    community_lat: float = 0.0
    score: int = 0
    created_at: str = field(default_factory=lambda: datetime.now().isoformat())


# ==================== 抽象接口 ====================

class IDataSource(ABC):
    """数据源接口（V6.1 实现：AmapDataSource）"""

    @abstractmethod
    async def search_around(
        self, lng: float, lat: float, radius_m: int, keywords: List[str]
    ) -> List[POI]:
        """在 (lng, lat) 中心 radius_m 米范围内搜索 POI"""
        ...

    @abstractmethod
    async def get_community_detail(self, community_id: str) -> Optional[Community]:
        """获取小区详情（含楼栋列表）"""
        ...


class IFengShuiEvaluator(ABC):
    """风水评估器接口（V6.1 实现：RealFengShuiEvaluator）"""

    @abstractmethod
    async def evaluate(self, community: Community, pois: List[POI]) -> Evaluation:
        """基于真实 POI 数据评估小区风水"""
        ...


class IDataService(ABC):
    """数据服务统一接口（V6.1 实现：SqliteDataService）"""

    @abstractmethod
    async def save_evaluation(self, evaluation: Evaluation) -> None: ...

    @abstractmethod
    async def get_evaluation(self, community_id: str) -> Optional[Evaluation]: ...

    @abstractmethod
    async def save_favorite(
        self,
        user_id: str,
        community_id: str,
        community_name: str = "",
        community_address: str = "",
        community_lng: float = 0.0,
        community_lat: float = 0.0,
        score: int = 0,
    ) -> None: ...

    @abstractmethod
    async def get_favorites(self, user_id: str) -> List[str]: ...

    @abstractmethod
    async def get_favorites_detail(self, user_id: str) -> List[FavoriteEntry]: ...

    @abstractmethod
    async def delete_favorite(self, user_id: str, community_id: str) -> bool: ...

    # ==================== V7.x 管理后台接口 ====================

    @abstractmethod
    async def get_evaluations_page(
        self, page: int = 1, page_size: int = 20
    ) -> tuple[List[Evaluation], int]:
        """分页查询评估记录，返回 (records, total_count)"""
        ...

    @abstractmethod
    async def get_stats(self) -> dict:
        """获取系统统计概览：评估总数、收藏总数"""
        ...

    @abstractmethod
    async def delete_evaluation(self, community_id: str) -> bool:
        """删除评估记录"""
        ...


# ==================== 错误码 ====================

class ErrorCode:
    INVALID_COORDINATE = "E001"        # 经纬度无效
    API_QUOTA_EXCEEDED = "E002"        # 高德 API 配额超限
    NO_POI_FOUND = "E003"              # 范围内无 POI
    EVALUATION_INSUFFICIENT = "E004"   # 评估数据不足
    COMMUNITY_NOT_FOUND = "E005"       # 小区未找到
    NETWORK_TIMEOUT = "E006"           # 网络超时
