"""
RealFengShuiEvaluator（V6.4）
=============================

实现 IFengShuiEvaluator 接口，基于真实 POI 数据评估小区风水。
迁移自前端 src/js/fengshui-engine.js 的核心逻辑。

评分模型：
  1. 动气局分（layout_score）：根据周边建筑分布判断 U/L/两仪/四象/八卦局
  2. 零正神分（zero_positive_score）：根据 POI 方位与零正神匹配度
  3. 周边分（surrounding_score）：根据煞气检测结果
  4. 总分（total_score）：综合以上三项，0-100
"""
import json
import math
import logging
import os
from typing import List, Optional, Dict, Any, Tuple
from datetime import datetime

from backend.interfaces import IFengShuiEvaluator, Community, POI, Evaluation

logger = logging.getLogger(__name__)

# 规则文件路径（项目根目录）
RULES_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "src", "data", "fengshui-rules.json",
)


class RealFengShuiEvaluator(IFengShuiEvaluator):
    """基于真实 POI 数据的风水评估器"""

    def __init__(self, rules_path: str = RULES_PATH):
        self.rules_path = rules_path
        self._rules: Optional[Dict[str, Any]] = None

    async def _load_rules(self) -> Dict[str, Any]:
        """加载风水规则数据"""
        if self._rules is not None:
            return self._rules
        if not os.path.exists(self.rules_path):
            logger.warning(f"[RealFengShuiEvaluator] 规则文件不存在: {self.rules_path}，使用硬编码默认值")
            self._rules = self._get_default_rules()
            return self._rules
        with open(self.rules_path, "r", encoding="utf-8") as f:
            self._rules = json.load(f)
        logger.info(f"[RealFengShuiEvaluator] 规则加载成功: {self.rules_path}")
        return self._rules

    @staticmethod
    def _get_default_rules() -> Dict[str, Any]:
        """规则文件不存在时的硬编码默认值"""
        return {
            "version": "1.0",
            "trigrams": [
                {"name": "坎", "direction": "北", "element": "水", "degrees": [337.5, 360], "degrees2": [0, 22.5]},
                {"name": "艮", "direction": "东北", "element": "土", "degrees": [22.5, 67.5]},
                {"name": "震", "direction": "东", "element": "木", "degrees": [67.5, 112.5]},
                {"name": "巽", "direction": "东南", "element": "木", "degrees": [112.5, 157.5]},
                {"name": "离", "direction": "南", "element": "火", "degrees": [157.5, 202.5]},
                {"name": "坤", "direction": "西南", "element": "土", "degrees": [202.5, 247.5]},
                {"name": "兑", "direction": "西", "element": "金", "degrees": [247.5, 292.5]},
                {"name": "乾", "direction": "西北", "element": "金", "degrees": [292.5, 337.5]},
            ],
            "zeroGod": {
                "directions": [
                    {"name": "东", "trigram": "震", "element": "木", "degrees": [67.5, 112.5]},
                    {"name": "东南", "trigram": "巽", "element": "木", "degrees": [112.5, 157.5]},
                    {"name": "西南", "trigram": "坤", "element": "土", "degrees": [202.5, 247.5]},
                    {"name": "北", "trigram": "坎", "element": "水", "degrees": [337.5, 360], "degrees2": [0, 22.5]},
                ]
            },
            "positiveGod": {
                "directions": [
                    {"name": "南", "trigram": "离", "element": "火", "degrees": [157.5, 202.5]},
                    {"name": "西", "trigram": "兑", "element": "金", "degrees": [247.5, 292.5]},
                    {"name": "东北", "trigram": "艮", "element": "土", "degrees": [22.5, 67.5]},
                    {"name": "西北", "trigram": "乾", "element": "金", "degrees": [292.5, 337.5]},
                ]
            },
            "layoutTypes": {
                "types": [
                    {"id": "liangYi", "name": "两仪局", "baseScore": 50, "description": "180度空，180度实"},
                    {"id": "siXiang", "name": "四象局", "baseScore": 55, "description": "90度角空，270度实"},
                    {"id": "baGua", "name": "八卦局", "baseScore": 55, "description": "45度角空，315度实"},
                    {"id": "lJuQingLong", "name": "青龙L局", "baseScore": 60, "description": "左侧青龙方建筑高于右侧"},
                    {"id": "lJuBaiHu", "name": "白虎L局", "baseScore": 60, "description": "右侧白虎方建筑高于左侧"},
                    {"id": "uJu", "name": "U局", "baseScore": 65, "description": "两侧环抱，气聚不散"},
                ]
            },
            "scoring": {
                "recommendationLevels": [
                    {"minScore": 80, "label": "强烈推荐", "color": "green", "cssClass": "highly-recommended", "description": "风水极佳"},
                    {"minScore": 65, "label": "推荐", "color": "lightgreen", "cssClass": "recommended", "description": "风水良好"},
                    {"minScore": 50, "label": "一般", "color": "yellow", "cssClass": "neutral", "description": "风水一般"},
                    {"minScore": 0, "label": "不推荐", "color": "red", "cssClass": "not-recommended", "description": "风水不佳"},
                ]
            },
        }

    # ==================== 工具函数 ====================

    @staticmethod
    def _normalize_degrees(degrees: float) -> float:
        """标准化到 0-360 范围"""
        return ((degrees % 360) + 360) % 360

    @staticmethod
    def _is_in_range(degrees: float, range_obj: Dict[str, Any]) -> bool:
        """判断度数是否在指定范围内（支持跨0度边界）"""
        degs = range_obj.get("degrees", [0, 0])
        if len(degs) < 2:
            return False
        if degrees >= degs[0] and degrees <= degs[1]:
            return True
        degs2 = range_obj.get("degrees2")
        if degs2 and len(degs2) >= 2:
            return degrees >= degs2[0] and degrees <= degs2[1]
        return False

    @staticmethod
    def _haversine_distance(lng1: float, lat1: float, lng2: float, lat2: float) -> float:
        """Haversine 公式计算两点距离（千米）"""
        R = 6371.0
        to_rad = lambda d: d * math.pi / 180.0
        dlat = to_rad(lat2 - lat1)
        dlng = to_rad(lng2 - lng1)
        a = math.sin(dlat / 2) ** 2 + math.cos(to_rad(lat1)) * math.cos(to_rad(lat2)) * math.sin(dlng / 2) ** 2
        c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
        return R * c

    @staticmethod
    def get_bearing(pointA: Tuple[float, float], pointB: Tuple[float, float]) -> float:
        """计算两点间的方位角（正北为0，顺时针）"""
        lng1, lat1 = pointA
        lng2, lat2 = pointB
        to_rad = lambda d: d * math.pi / 180.0
        to_deg = lambda r: r * 180.0 / math.pi
        lat1_r = to_rad(lat1)
        lat2_r = to_rad(lat2)
        dlng_r = to_rad(lng2 - lng1)
        y = math.sin(dlng_r) * math.cos(lat2_r)
        x = math.cos(lat1_r) * math.sin(lat2_r) - math.sin(lat1_r) * math.cos(lat2_r) * math.cos(dlng_r)
        bearing = to_deg(math.atan2(y, x))
        return ((bearing % 360) + 360) % 360

    # ==================== 方位分析 ====================

    def degrees_to_trigram(self, degrees: float) -> Dict[str, str]:
        """度数转八卦方位"""
        if degrees is None or math.isnan(degrees):
            return {"trigram": "未知", "direction": "未知", "element": "未知"}
        rules = self._rules
        if not rules or "trigrams" not in rules:
            return {"trigram": "未知", "direction": "未知", "element": "未知"}
        normalized = self._normalize_degrees(degrees)
        for trigram in rules["trigrams"]:
            if self._is_in_range(normalized, trigram):
                return {
                    "trigram": trigram["name"],
                    "direction": trigram["direction"],
                    "element": trigram["element"],
                }
        return {"trigram": "未知", "direction": "未知", "element": "未知"}

    def check_zero_positive(self, degrees: float) -> Dict[str, str]:
        """判断某个方位是零神还是正神"""
        if degrees is None or math.isnan(degrees):
            return {"type": "neutral", "trigram": "未知", "direction": "未知"}
        rules = self._rules
        if not rules or "zeroGod" not in rules:
            return {"type": "neutral", "trigram": "未知", "direction": "未知"}
        normalized = self._normalize_degrees(degrees)

        # 检查零神方
        for d in rules["zeroGod"]["directions"]:
            if self._is_in_range(normalized, d):
                return {"type": "zeroGod", "trigram": d["trigram"], "direction": d["name"]}

        # 检查正神方
        for d in rules["positiveGod"]["directions"]:
            if self._is_in_range(normalized, d):
                return {"type": "positiveGod", "trigram": d["trigram"], "direction": d["name"]}

        return {"type": "neutral", "trigram": "未知", "direction": "未知"}

    # ==================== 动气局判断 ====================

    def _determine_layout_type(self, left_buildings: List[Dict], right_buildings: List[Dict],
                               target_height: float = 0) -> Dict[str, Any]:
        """根据周边建筑数据判断动气局类型"""
        rules = self._rules
        layout_types = rules.get("layoutTypes", {}).get("types", []) if rules else []

        # 计算左右建筑最高高度
        left_max = max((b.get("height", 0) or 0) for b in left_buildings) if left_buildings else 0
        right_max = max((b.get("height", 0) or 0) for b in right_buildings) if right_buildings else 0

        left_higher = left_max > target_height
        right_higher = right_max > target_height

        # U局：左右都有建筑且都超过目标高度
        if left_higher and right_higher:
            u_ju = next((t for t in layout_types if t["id"] == "uJu"), None)
            if u_ju:
                return {"type": "uJu", "name": "U局", "baseScore": 65, "description": u_ju.get("description", "")}

        # 青龙L局：仅左侧更高
        if left_higher and not right_higher:
            l_ju = next((t for t in layout_types if t["id"] == "lJuQingLong"), None)
            if l_ju:
                return {"type": "lJuQingLong", "name": "青龙L局", "baseScore": 60, "description": l_ju.get("description", "")}

        # 白虎L局：仅右侧更高
        if not left_higher and right_higher:
            l_ju = next((t for t in layout_types if t["id"] == "lJuBaiHu"), None)
            if l_ju:
                return {"type": "lJuBaiHu", "name": "白虎L局", "baseScore": 60, "description": l_ju.get("description", "")}

        # 默认：两仪局
        liang_yi = next((t for t in layout_types if t["id"] == "liangYi"), None)
        if liang_yi:
            return {"type": "liangYi", "name": "两仪局", "baseScore": 50, "description": liang_yi.get("description", "")}
        return {"type": "liangYi", "name": "两仪局", "baseScore": 50, "description": "180度空，180度实"}

    # ==================== 煞气检测 ====================

    def _detect_road_shaqi(self, road_pois: List[POI], community_lng: float, community_lat: float) -> List[Dict]:
        """检测道路煞气"""
        issues = []
        if not road_pois or len(road_pois) < 2:
            return issues

        # 取道路 POI 的坐标点
        road_points = [(p.lng, p.lat) for p in road_pois]
        house_point = (community_lng, community_lat)

        # 取最远的两个点作为道路起点和终点
        start = road_points[0]
        end = road_points[-1]

        # 道路起点到终点的方位
        road_bearing = self.get_bearing(start, end)
        # 道路终点到房屋的方位
        end_to_house = self.get_bearing(end, house_point)
        # 道路终点到房屋的距离
        distance_km = self._haversine_distance(end[0], end[1], house_point[0], house_point[1])

        # 方位角差异
        bearing_diff = abs(road_bearing - end_to_house)
        if bearing_diff > 180:
            bearing_diff = 360 - bearing_diff

        # 路冲判定：方向一致（偏差<30度），且距离<500米
        if bearing_diff < 30 and distance_km < 0.5:
            severity = "high" if distance_km < 0.1 else "medium"
            issues.append({
                "type": "luChong",
                "name": "路冲",
                "severity": severity,
                "penalty": -15,
                "description": f"道路直冲，距离约{int(distance_km * 1000)}米",
            })

        # 反弓水检测（至少3个点）
        if len(road_points) >= 3:
            mid_idx = len(road_points) // 2
            mid = road_points[mid_idx]
            line_mid_lng = (start[0] + end[0]) / 2
            line_mid_lat = (start[1] + end[1]) / 2

            road_curve_lng = mid[0] - line_mid_lng
            road_curve_lat = mid[1] - line_mid_lat
            house_dir_lng = house_point[0] - line_mid_lng
            house_dir_lat = house_point[1] - line_mid_lat

            dot_product = road_curve_lng * house_dir_lng + road_curve_lat * house_dir_lat
            if dot_product > 0:
                issues.append({
                    "type": "fanGongShui",
                    "name": "反弓水",
                    "severity": "medium",
                    "penalty": -10,
                    "description": "道路呈反弓形，弧形凸向房屋",
                })

        return issues

    def _detect_baihu_guotang(self, left_buildings: List[Dict], right_buildings: List[Dict]) -> List[Dict]:
        """检测白虎过堂"""
        issues = []
        left_max = max((b.get("height", 0) or 0) for b in left_buildings) if left_buildings else 0
        right_max = max((b.get("height", 0) or 0) for b in right_buildings) if right_buildings else 0

        if right_max > left_max * 1.2 and left_max > 0:
            issues.append({
                "type": "baiHuGuoTang",
                "name": "白虎过堂",
                "severity": "medium",
                "penalty": -5,
                "description": "右侧（白虎方）建筑明显高于左侧（青龙方）",
            })
        return issues

    # ==================== 推荐等级 ====================

    def _get_recommendation_level(self, score: int) -> Dict[str, Any]:
        """根据分数获取推荐等级"""
        rules = self._rules
        levels = rules.get("scoring", {}).get("recommendationLevels", []) if rules else []
        if not levels:
            levels = [
                {"minScore": 80, "label": "强烈推荐", "color": "green", "cssClass": "highly-recommended", "description": "风水极佳"},
                {"minScore": 65, "label": "推荐", "color": "lightgreen", "cssClass": "recommended", "description": "风水良好"},
                {"minScore": 50, "label": "一般", "color": "yellow", "cssClass": "neutral", "description": "风水一般"},
                {"minScore": 0, "label": "不推荐", "color": "red", "cssClass": "not-recommended", "description": "风水不佳"},
            ]

        for level in levels:
            if score >= level["minScore"]:
                return level
        return levels[-1]

    # ==================== POI 分类 ====================

    @staticmethod
    def _classify_pois(pois: List[POI]) -> Dict[str, List[POI]]:
        """将 POI 按类型分类"""
        result: Dict[str, List[POI]] = {"roads": [], "water": [], "buildings": [], "other": []}
        road_keywords = ["道路", "公路", "大道", "街", "路", "快速路", "高架"]
        water_keywords = ["河", "湖", "江", "水"]
        building_keywords = ["小区", "住宅", "大厦", "楼", "商务楼", "商务住宅", "公寓", "花园"]

        for poi in pois:
            name = poi.name or ""
            category = poi.category or ""
            combined = name + category

            is_road = any(kw in combined for kw in road_keywords)
            is_water = any(kw in combined for kw in water_keywords)
            is_building = any(kw in combined for kw in building_keywords)

            if is_road:
                result["roads"].append(poi)
            if is_water:
                result["water"].append(poi)
            if is_building:
                result["buildings"].append(poi)
            if not is_road and not is_water and not is_building:
                result["other"].append(poi)

        return result

    def _analyze_buildings(self, building_pois: List[POI], center_lng: float, center_lat: float) -> Tuple[List[Dict], List[Dict]]:
        """分析建筑 POI，分为左右两侧"""
        left_buildings = []
        right_buildings = []

        for poi in building_pois:
            bearing = self.get_bearing((center_lng, center_lat), (poi.lng, poi.lat))
            # 假设建筑朝向为北（0度），左侧为西（270度），右侧为东（90度）
            # 实际判断：以建筑朝向为基准，左右各90度
            # 这里简化：以正北为基准，0-180为右侧，180-360为左侧
            b_info = {"lng": poi.lng, "lat": poi.lat, "distance_m": poi.distance_m or 0, "height": 30}
            if 0 <= bearing <= 180:
                right_buildings.append(b_info)
            else:
                left_buildings.append(b_info)

        return left_buildings, right_buildings

    # ==================== 主入口 ====================

    async def evaluate(self, community: Community, pois: List[POI]) -> Evaluation:
        """基于真实 POI 数据评估小区风水"""
        await self._load_rules()

        community_id = community.id
        center_lng = community.lng
        center_lat = community.lat

        # POI 为空 → 数据不足
        if not pois:
            return Evaluation(
                community_id=community_id,
                total_score=0,
                data_sufficient=False,
                note="周边 1km 内未检索到风水相关 POI，需现场验证",
                evaluated_at=datetime.now().isoformat(),
            )

        # 1. 分类 POI
        classified = self._classify_pois(pois)
        building_pois = classified["buildings"]
        road_pois = classified["roads"]
        water_pois = classified["water"]

        # 2. 分析建筑分布
        left_buildings, right_buildings = self._analyze_buildings(building_pois, center_lng, center_lat)

        # 3. 判断动气局
        layout = self._determine_layout_type(left_buildings, right_buildings)
        layout_score = layout.get("baseScore", 50)
        layout_type = layout.get("type", "liangYi")
        layout_name = layout.get("name", "两仪局")

        # 4. 零正神分析
        zero_god_direction = None
        positive_god_direction = None
        zero_positive_score = 50

        # 检查水 POI 的方位（零神方见水为吉）
        for poi in water_pois:
            bearing = self.get_bearing((center_lng, center_lat), (poi.lng, poi.lat))
            zp = self.check_zero_positive(bearing)
            if zp["type"] == "zeroGod":
                zero_god_direction = zp["direction"]
                zero_positive_score = 70  # 零神方见水 → 加分

        # 检查建筑 POI 的方位（正神方见山/楼为吉）
        for poi in building_pois:
            bearing = self.get_bearing((center_lng, center_lat), (poi.lng, poi.lat))
            zp = self.check_zero_positive(bearing)
            if zp["type"] == "positiveGod":
                if positive_god_direction is None:
                    positive_god_direction = zp["direction"]
                    if zero_positive_score < 80:
                        zero_positive_score = 80  # 正神方见楼 → 加分

        # 如果零神方见水且正神方见楼 → 城门诀
        if zero_god_direction and positive_god_direction:
            zero_positive_score = 100
            issue_details = ["城门诀符合：零神方见水，正神方见楼"]

        # 5. 煞气检测
        issues = []
        road_issues = self._detect_road_shaqi(road_pois, center_lng, center_lat)
        issues.extend(road_issues)
        baihu_issues = self._detect_baihu_guotang(left_buildings, right_buildings)
        issues.extend(baihu_issues)

        # 6. 计算周边分
        surrounding_score = 100
        total_penalty = 0
        issue_details = []
        for issue in issues:
            total_penalty += abs(issue.get("penalty", 0))
            issue_details.append(issue.get("description", ""))

        surrounding_score = max(0, 100 - total_penalty * 10)

        # 7. 计算总分
        total_score = layout_score + zero_positive_score - 50 + surrounding_score - 50
        total_score = max(0, min(100, total_score))

        # 8. 构建加分项
        bonus_details = []
        if zero_god_direction and positive_god_direction:
            bonus_details.append("城门诀符合：零神方见水，正神方见楼")
        if layout_type == "uJu":
            bonus_details.append("U局环抱：两侧建筑环抱，气聚不散")

        return Evaluation(
            community_id=community_id,
            total_score=total_score,
            layout_type=layout_type,
            layout_name=layout_name,
            zero_god_direction=zero_god_direction,
            positive_god_direction=positive_god_direction,
            layout_score=layout_score,
            zero_positive_score=zero_positive_score,
            surrounding_score=surrounding_score,
            has_issue=len(issues) > 0,
            issue_details=issue_details,
            bonus_details=bonus_details,
            data_sufficient=True,
            note=f"基于 {len(pois)} 个 POI 数据评估",
            evaluated_at=datetime.now().isoformat(),
        )