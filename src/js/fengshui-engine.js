/**
 * 风水找房 - 风水评估引擎
 * 负责：规则加载、方位分析、动气局判断、煞气检测、综合评分
 * 版本：V1.0
 */

// ==================== 风水评估引擎 ====================
const FengShuiEngine = {
  /** @type {Object|null} 从 fengshui-rules.json 加载的规则数据 */
  rules: null,

  /** @type {boolean} 引擎是否已初始化 */
  _initialized: false,

  // ==================== 初始化 ====================

  /**
   * 加载风水规则数据并初始化引擎
   * @returns {Promise<Object>} 规则数据
   */
  async init() {
    if (this._initialized) {
      console.log('[FengShuiEngine] 引擎已初始化，跳过重复加载');
      return this.rules;
    }

    console.log('[FengShuiEngine] 正在加载风水规则数据...');

    try {
      const response = await fetch('src/data/fengshui-rules.json');
      if (!response.ok) {
        throw new Error('规则数据加载失败，HTTP状态码: ' + response.status);
      }
      this.rules = await response.json();
    } catch (err) {
      console.warn('[FengShuiEngine] fetch 加载失败（可能是 file:// 协议），尝试使用内联数据:', err.message);
      // 降级方案：使用内联 JS 变量（file:// 协议下 JSON fetch 会被 CORS 阻止）
      if (window.__FENGSHUI_RULES__) {
        console.log('[FengShuiEngine] 使用内联规则数据');
        this.rules = window.__FENGSHUI_RULES__;
      } else {
        console.error('[FengShuiEngine] 规则数据加载失败，无内联数据可用');
        throw err;
      }
    }

    this._initialized = true;
    console.log('[FengShuiEngine] 规则数据加载成功，版本:', this.rules.version);

    // 更新底部状态栏
    if (window.FengShuiApp && window.FengShuiApp.updateFooter) {
      window.FengShuiApp.updateFooter({ engine: '已就绪 V' + this.rules.version });
    }

    // 发布引擎就绪事件
    if (window.FengShuiApp && window.FengShuiApp.events) {
      window.FengShuiApp.events.emit('engine:ready', { engine: this });
    }

    return this.rules;
  },

  // ==================== 度数与范围判断工具 ====================

  /**
   * 判断度数是否在指定范围内（支持跨0度边界）
   * @param {number} degrees - 度数 0-360
   * @param {Object} range - 范围对象 {degrees: [min, max], degrees2?: [min, max]}
   * @returns {boolean}
   */
  isInRange(degrees, range) {
    // 跨0度边界的情况（如坎卦 337.5-360 和 0-22.5）
    if (range.degrees2) {
      return (degrees >= range.degrees[0] && degrees <= range.degrees[1]) ||
             (degrees >= range.degrees2[0] && degrees <= range.degrees2[1]);
    }
    return degrees >= range.degrees[0] && degrees <= range.degrees[1];
  },

  // ==================== 2. 方位分析工具函数 ====================

  /**
   * 度数转八卦方位
   * @param {number} degrees - 度数（0-360）
   * @returns {{trigram: string, direction: string, element: string}}
   *   例：{trigram: "坎", direction: "北", element: "水"}
   */
  degreesToTrigram(degrees) {
    // 校验输入
    if (degrees == null || isNaN(degrees)) {
      console.warn('[FengShuiEngine] degreesToTrigram: 无效的度数输入', degrees);
      return { trigram: '未知', direction: '未知', element: '未知' };
    }

    // 规则未加载时返回默认值
    if (!this.rules || !this.rules.trigrams) {
      console.warn('[FengShuiEngine] degreesToTrigram: 规则未加载');
      return { trigram: '未知', direction: '未知', element: '未知' };
    }

    // 标准化到 0-360 范围
    let normalized = ((degrees % 360) + 360) % 360;

    const trigrams = this.rules.trigrams;
    for (let i = 0; i < trigrams.length; i++) {
      if (this.isInRange(normalized, trigrams[i])) {
        return {
          trigram: trigrams[i].name,
          direction: trigrams[i].direction,
          element: trigrams[i].element
        };
      }
    }

    // 理论上不会走到这里，但保留兜底
    console.warn('[FengShuiEngine] degreesToTrigram: 未匹配到卦象，度数=', normalized);
    return { trigram: '未知', direction: '未知', element: '未知' };
  },

  /**
   * 判断某个方位是零神还是正神
   * @param {number} degrees - 度数（0-360）
   * @returns {{type: string, trigram: string, direction: string}}
   *   type: "zeroGod"（零神，旺财）| "positiveGod"（正神，旺丁）| "neutral"（中性）
   */
  checkZeroPositive(degrees) {
    if (degrees == null || isNaN(degrees)) {
      console.warn('[FengShuiEngine] checkZeroPositive: 无效的度数输入', degrees);
      return { type: 'neutral', trigram: '未知', direction: '未知' };
    }

    // 规则未加载时返回默认值
    if (!this.rules || !this.rules.zeroGod) {
      console.warn('[FengShuiEngine] checkZeroPositive: 规则未加载');
      return { type: 'neutral', trigram: '未知', direction: '未知' };
    }

    let normalized = ((degrees % 360) + 360) % 360;

    // 先检查零神方
    const zeroGodDirs = this.rules.zeroGod.directions;
    for (let i = 0; i < zeroGodDirs.length; i++) {
      if (this.isInRange(normalized, zeroGodDirs[i])) {
        return {
          type: 'zeroGod',
          trigram: zeroGodDirs[i].trigram,
          direction: zeroGodDirs[i].name
        };
      }
    }

    // 再检查正神方
    const positiveGodDirs = this.rules.positiveGod.directions;
    for (let i = 0; i < positiveGodDirs.length; i++) {
      if (this.isInRange(normalized, positiveGodDirs[i])) {
        return {
          type: 'positiveGod',
          trigram: positiveGodDirs[i].trigram,
          direction: positiveGodDirs[i].name
        };
      }
    }

    // 边界情况：理论上八卦覆盖了全部360度，但以防万一
    return { type: 'neutral', trigram: '未知', direction: '未知' };
  },

  /**
   * 计算两个坐标点之间的方位角（从点A看B的方向）
   * 使用球面三角公式计算大圆方位角
   * @param {number[]} pointA - [经度, 纬度]
   * @param {number[]} pointB - [经度, 纬度]
   * @returns {number} 方位角度数（0-360，正北为0，顺时针增加）
   */
  getBearing(pointA, pointB) {
    const [lng1, lat1] = pointA;
    const [lng2, lat2] = pointB;

    // 角度转弧度
    const toRad = (deg) => deg * Math.PI / 180;
    const toDeg = (rad) => rad * 180 / Math.PI;

    const lat1Rad = toRad(lat1);
    const lat2Rad = toRad(lat2);
    const deltaLng = toRad(lng2 - lng1);

    const y = Math.sin(deltaLng) * Math.cos(lat2Rad);
    const x = Math.cos(lat1Rad) * Math.sin(lat2Rad) -
              Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(deltaLng);

    let bearing = toDeg(Math.atan2(y, x));

    // 标准化到 0-360
    return ((bearing % 360) + 360) % 360;
  },

  // ==================== 3. 动气局判断 ====================

  /**
   * 根据周边建筑数据判断动气局类型
   * @param {Object} surroundingData - 周边数据
   * @param {Object} surroundingData.leftBuilding - 左侧建筑 {height, distance}
   * @param {Object} surroundingData.rightBuilding - 右侧建筑 {height, distance}
   * @param {number} [surroundingData.frontOpen] - 前方开放角度（度数）
   * @param {number} [surroundingData.backSolid] - 后方实靠角度（度数）
   * @param {number} [surroundingData.targetHeight] - 目标建筑高度
   * @returns {{type: string, name: string, baseScore: number, description: string}}
   */
  determineLayoutType(surroundingData) {
    const { leftBuilding, rightBuilding, frontOpen, backSolid, targetHeight } = surroundingData;

    // 规则未加载时使用默认值
    if (!this.rules || !this.rules.layoutTypes) {
      console.warn('[FengShuiEngine] determineLayoutType: 规则未加载，使用默认值');
      return { type: 'liangYi', name: '两仪局', baseScore: 50, description: '180度空，180度实（默认）' };
    }

    const layoutTypes = this.rules.layoutTypes.types;

    // 判断左右建筑情况
    const leftExists = leftBuilding && leftBuilding.height != null;
    const rightExists = rightBuilding && rightBuilding.height != null;
    const targetH = targetHeight || 0;

    const leftHigher = leftExists && leftBuilding.height > targetH;
    const rightHigher = rightExists && rightBuilding.height > targetH;

    // U局：左右都有建筑且高度都超过目标建筑
    if (leftHigher && rightHigher) {
      const uJu = layoutTypes.find(t => t.id === 'uJu');
      return {
        type: uJu.id,
        name: uJu.name,
        baseScore: uJu.baseScore,
        description: uJu.description
      };
    }

    // 青龙L局：只有左侧（或左侧更高）
    if (leftHigher && !rightHigher) {
      const lJuQingLong = layoutTypes.find(t => t.id === 'lJuQingLong');
      return {
        type: lJuQingLong.id,
        name: lJuQingLong.name,
        baseScore: lJuQingLong.baseScore,
        description: lJuQingLong.description
      };
    }

    // 白虎L局：只有右侧（或右侧更高）
    if (!leftHigher && rightHigher) {
      const lJuBaiHu = layoutTypes.find(t => t.id === 'lJuBaiHu');
      return {
        type: lJuBaiHu.id,
        name: lJuBaiHu.name,
        baseScore: lJuBaiHu.baseScore,
        description: lJuBaiHu.description
      };
    }

    // 左右都不高于目标建筑，根据前方开放角度判断
    if (frontOpen != null) {
      // 前方开放约180度 → 两仪局
      if (frontOpen >= 135 && frontOpen <= 225) {
        const liangYi = layoutTypes.find(t => t.id === 'liangYi');
        return {
          type: liangYi.id,
          name: liangYi.name,
          baseScore: liangYi.baseScore,
          description: liangYi.description
        };
      }

      // 前方开放约90度 → 四象局
      if (frontOpen >= 67 && frontOpen <= 135) {
        const siXiang = layoutTypes.find(t => t.id === 'siXiang');
        return {
          type: siXiang.id,
          name: siXiang.name,
          baseScore: siXiang.baseScore,
          description: siXiang.description
        };
      }

      // 前方开放约45度 → 八卦局
      if (frontOpen >= 22 && frontOpen <= 67) {
        const baGua = layoutTypes.find(t => t.id === 'baGua');
        return {
          type: baGua.id,
          name: baGua.name,
          baseScore: baGua.baseScore,
          description: baGua.description
        };
      }
    }

    // 兜底：默认返回两仪局
    console.warn('[FengShuiEngine] determineLayoutType: 无法精确判断动气局，默认返回两仪局');
    const liangYi = layoutTypes.find(t => t.id === 'liangYi');
    return {
      type: liangYi.id,
      name: liangYi.name,
      baseScore: liangYi.baseScore,
      description: liangYi.description
    };
  },

  // ==================== 4. 煞气检测 ====================

  /**
   * 检测道路是否形成煞气（反弓水/路冲）
   * @param {Array<number[]>} roadPoints - 道路坐标点数组 [[lng, lat], ...]
   * @param {number[]} housePoint - 房屋坐标 [lng, lat]
   * @returns {{hasSha: boolean, type: string|null, severity: string, description: string}}
   */
  detectRoadShaQi(roadPoints, housePoint) {
    if (!roadPoints || roadPoints.length < 2 || !housePoint) {
      return { hasSha: false, type: null, severity: 'low', description: '' };
    }

    const [hLng, hLat] = housePoint;

    // ---- 检测路冲：道路是否直冲房屋 ----
    // 取道路起点和终点连线，判断其延长线是否指向房屋
    const roadStart = roadPoints[0];
    const roadEnd = roadPoints[roadPoints.length - 1];

    // 道路起点到终点的方位
    const roadBearing = this.getBearing(roadStart, roadEnd);

    // 道路终点到房屋的方位
    const roadToHouseBearing = this.getBearing(roadEnd, housePoint);

    // 道路终点到房屋的距离
    const roadToHouseDist = this._haversineDistance(roadEnd[0], roadEnd[1], hLng, hLat);

    // 方位角差异（取最短角差）
    let bearingDiff = Math.abs(roadBearing - roadToHouseBearing);
    if (bearingDiff > 180) bearingDiff = 360 - bearingDiff;

    // 路冲判定：道路指向与道路→房屋方向一致（偏差<30度），且距离在合理范围内
    const isLuChong = bearingDiff < 30 && roadToHouseDist < 0.5; // 500米内
    if (isLuChong) {
      return {
        hasSha: true,
        type: 'luChong',
        severity: roadToHouseDist < 0.1 ? 'high' : 'medium',
        description: '道路直冲大门，距离约' + Math.round(roadToHouseDist * 1000) + '米'
      };
    }

    // ---- 检测反弓水：道路是否呈弧形凸向房屋 ----
    if (roadPoints.length >= 3) {
      const isFanGong = this._isFanGongShui(roadPoints, housePoint);
      if (isFanGong) {
        return {
          hasSha: true,
          type: 'fanGongShui',
          severity: 'medium',
          description: '道路呈反弓形，弧形凸向房屋'
        };
      }
    }

    return { hasSha: false, type: null, severity: 'low', description: '' };
  },

  /**
   * 判断道路是否呈反弓形（弧形凸向房屋）
   * @param {Array<number[]>} roadPoints - 道路坐标点
   * @param {number[]} housePoint - 房屋坐标
   * @returns {boolean}
   * @private
   */
  _isFanGongShui(roadPoints, housePoint) {
    // 取道路的中间点，计算道路弯曲方向
    const midIdx = Math.floor(roadPoints.length / 2);
    const start = roadPoints[0];
    const mid = roadPoints[midIdx];
    const end = roadPoints[roadPoints.length - 1];

    // 道路起点到终点的直线中点
    const lineMidLng = (start[0] + end[0]) / 2;
    const lineMidLat = (start[1] + end[1]) / 2;

    // 道路实际中点与直线中点的偏移方向
    const roadCurveLng = mid[0] - lineMidLng;
    const roadCurveLat = mid[1] - lineMidLat;

    // 直线中点到房屋的方向
    const houseDirLng = housePoint[0] - lineMidLng;
    const houseDirLat = housePoint[1] - lineMidLat;

    // 如果道路弯曲方向与房屋方向一致，说明道路凸向房屋 → 反弓水
    const dotProduct = roadCurveLng * houseDirLng + roadCurveLat * houseDirLat;
    return dotProduct > 0;
  },

  /**
   * 检测尖角冲射
   * @param {Array<number[]>} buildingCorners - 周边建筑角点坐标数组 [[lng, lat], ...]
   * @param {number[]} housePoint - 房屋坐标 [lng, lat]
   * @param {Object} houseSize - 房屋尺寸 {width, height}（单位：米）
   * @returns {{hasSha: boolean, count: number, details: Array}}
   */
  detectSharpCornerShaQi(buildingCorners, housePoint, houseSize) {
    if (!buildingCorners || buildingCorners.length === 0 || !housePoint) {
      return { hasSha: false, count: 0, details: [] };
    }

    // 尖角冲射有效范围：3倍房屋长度
    const houseLength = (houseSize && houseSize.width) ? houseSize.width : 15; // 默认15米
    const maxDistance = houseLength * 3 / 1000; // 转换为千米（经纬度距离）

    const details = [];
    const [hLng, hLat] = housePoint;

    for (let i = 0; i < buildingCorners.length; i++) {
      const corner = buildingCorners[i];
      const dist = this._haversineDistance(corner[0], corner[1], hLng, hLat);

      if (dist <= maxDistance) {
        // 计算角点相对于房屋的方位
        const bearing = this.getBearing(housePoint, corner);
        const bearingInfo = this.degreesToTrigram(bearing);

        details.push({
          cornerIndex: i,
          coordinate: corner,
          distance: Math.round(dist * 1000), // 转换为米
          bearing: Math.round(bearing),
          direction: bearingInfo.direction,
          trigram: bearingInfo.trigram
        });
      }
    }

    return {
      hasSha: details.length > 0,
      count: details.length,
      details: details
    };
  },

  /**
   * 检测青龙白虎关系
   * @param {Array<Object>} leftBuildings - 左侧建筑数据 [{height, distance}, ...]
   * @param {Array<Object>} rightBuildings - 右侧建筑数据 [{height, distance}, ...]
   * @returns {{dragonStronger: boolean, tigerStronger: boolean, balanced: boolean, hasBaiHuGuoTang: boolean}}
   */
  checkDragonTiger(leftBuildings, rightBuildings) {
    // 计算左侧（青龙）建筑的最大高度和平均高度
    let leftMaxHeight = 0;
    let leftAvgHeight = 0;
    if (leftBuildings && leftBuildings.length > 0) {
      leftMaxHeight = Math.max(...leftBuildings.map(b => b.height || 0));
      leftAvgHeight = leftBuildings.reduce((sum, b) => sum + (b.height || 0), 0) / leftBuildings.length;
    }

    // 计算右侧（白虎）建筑的最大高度和平均高度
    let rightMaxHeight = 0;
    let rightAvgHeight = 0;
    if (rightBuildings && rightBuildings.length > 0) {
      rightMaxHeight = Math.max(...rightBuildings.map(b => b.height || 0));
      rightAvgHeight = rightBuildings.reduce((sum, b) => sum + (b.height || 0), 0) / rightBuildings.length;
    }

    const dragonStronger = leftMaxHeight > rightMaxHeight;
    const tigerStronger = rightMaxHeight > leftMaxHeight;
    const balanced = Math.abs(leftMaxHeight - rightMaxHeight) < 1; // 高度差小于1米视为平衡
    const hasBaiHuGuoTang = tigerStronger && rightMaxHeight > leftMaxHeight * 1.2; // 白虎明显高于青龙

    return {
      dragonStronger,
      tigerStronger,
      balanced,
      hasBaiHuGuoTang
    };
  },

  // ==================== 5. 综合评分 ====================

  /**
   * 综合评分函数
   * @param {Object} evaluationData - 评估数据对象
   * @param {Object} evaluationData.layoutType - 动气局类型 {type, baseScore, name, ...}
   * @param {number} evaluationData.doorDirection - 门朝向度数
   * @param {Object} evaluationData.zeroPositiveCheck - 门朝向零正神判断
   * @param {Array} evaluationData.shaQiDetections - 煞气检测结果
   * @param {Array} evaluationData.bonuses - 加分项
   * @param {Object} evaluationData.houseInfo - 房屋信息
   * @returns {Object} 完整评估报告
   */
  evaluateHouse(evaluationData) {
    const {
      layoutType,
      doorDirection,
      zeroPositiveCheck,
      shaQiDetections = [],
      bonuses = [],
      houseInfo = {}
    } = evaluationData;

    // 1. 取布局基础分
    let baseScore = (layoutType && layoutType.baseScore != null) ? layoutType.baseScore : 50;

    // 2. 计算加分项
    let totalBonuses = 0;
    const bonusDetails = [];
    for (let i = 0; i < bonuses.length; i++) {
      const bonus = bonuses[i];
      totalBonuses += bonus.score || 0;
      bonusDetails.push({
        id: bonus.id,
        name: bonus.name || bonus.id,
        score: bonus.score || 0,
        member: bonus.member || null
      });
    }

    // 3. 计算扣分项
    let totalPenalties = 0;
    const penaltyDetails = [];
    for (let i = 0; i < shaQiDetections.length; i++) {
      const sha = shaQiDetections[i];
      const penalty = sha.scorePenalty || 0;
      totalPenalties += penalty;
      penaltyDetails.push({
        type: sha.type,
        name: sha.name || sha.type,
        severity: sha.severity || 'medium',
        penalty: penalty
      });
    }

    // 4. 计算总分
    let totalScore = baseScore + totalBonuses + totalPenalties;

    // 分数限制在 0-100 之间
    totalScore = Math.max(0, Math.min(100, totalScore));

    // 5. 获取推荐等级
    const recommendation = this.getRecommendationLevel(totalScore);

    // 6. 构建详细评分分解
    const breakdown = this._buildBreakdown(
      baseScore, totalBonuses, totalPenalties, totalScore,
      bonusDetails, penaltyDetails, layoutType, recommendation
    );

    // 7. 返回完整评估报告
    const evaluation = {
      totalScore: Math.round(totalScore),
      baseScore: baseScore,
      totalBonuses: totalBonuses,
      totalPenalties: totalPenalties,
      bonuses: bonusDetails,
      penalties: penaltyDetails,
      level: recommendation.label,
      color: recommendation.color,
      cssClass: recommendation.cssClass,
      breakdown: breakdown,
      layoutType: layoutType,
      zeroPositiveCheck: zeroPositiveCheck || null,
      houseInfo: houseInfo,
      evaluatedAt: new Date().toISOString()
    };

    return evaluation;
  },

  /**
   * 构建评分分解说明
   * @private
   */
  _buildBreakdown(baseScore, totalBonuses, totalPenalties, totalScore,
                   bonusDetails, penaltyDetails, layoutType, recommendation) {
    let text = '';

    // 基础分
    if (layoutType) {
      text += '【基础分】' + layoutType.name + '（' + layoutType.type + '）：' + baseScore + '分\n';
    } else {
      text += '【基础分】默认：' + baseScore + '分\n';
    }

    // 加分项
    if (bonusDetails.length > 0) {
      text += '【加分项】\n';
      for (const b of bonusDetails) {
        text += '  +' + b.score + ' ' + b.name;
        if (b.member) text += '（' + b.member + '）';
        text += '\n';
      }
      text += '  加分合计：+' + totalBonuses + '分\n';
    }

    // 扣分项
    if (penaltyDetails.length > 0) {
      text += '【扣分项】\n';
      for (const p of penaltyDetails) {
        text += '  ' + p.penalty + ' ' + p.name + '（' + p.severity + '）\n';
      }
      text += '  扣分合计：' + totalPenalties + '分\n';
    }

    // 总分
    text += '【总分】' + baseScore + ' + ' + totalBonuses + ' + (' + totalPenalties + ') = ' + Math.round(totalScore) + '分\n';
    text += '【等级】' + recommendation.label + '（' + recommendation.description + '）';

    return text;
  },

  // ==================== 6. 辅助函数 ====================

  /**
   * 根据分数获取推荐等级信息
   * @param {number} score - 评分（0-100）
   * @returns {{label: string, color: string, cssClass: string, description: string}}
   */
  getRecommendationLevel(score) {
    // 如果规则未加载，使用默认值
    if (!this.rules || !this.rules.scoring) {
      const defaults = [
        { minScore: 80, label: '强烈推荐', color: 'green', cssClass: 'highly-recommended', description: '风水极佳' },
        { minScore: 65, label: '推荐', color: 'lightgreen', cssClass: 'recommended', description: '风水良好' },
        { minScore: 50, label: '一般', color: 'yellow', cssClass: 'neutral', description: '风水一般' },
        { minScore: 0, label: '不推荐', color: 'red', cssClass: 'not-recommended', description: '风水不佳' }
      ];
      for (let i = 0; i < defaults.length; i++) {
        if (score >= defaults[i].minScore) {
          return defaults[i];
        }
      }
      return defaults[defaults.length - 1];
    }
    const levels = this.rules.scoring.recommendationLevels;

    // 从高到低遍历，找到第一个匹配的等级
    for (let i = 0; i < levels.length; i++) {
      if (score >= levels[i].minScore) {
        return {
          label: levels[i].label,
          color: levels[i].color,
          cssClass: levels[i].cssClass,
          description: levels[i].description
        };
      }
    }

    // 兜底：返回最低等级
    const last = levels[levels.length - 1];
    return {
      label: last.label,
      color: last.color,
      cssClass: last.cssClass,
      description: last.description
    };
  },

  /**
   * 生成评估摘要
   * @param {Object} evaluation - evaluateHouse() 返回的评估结果
   * @returns {string} 评估摘要文本
   */
  generateSummary(evaluation) {
    if (!evaluation) return '暂无评估数据';

    const { totalScore, level, layoutType, bonuses, penalties, houseInfo } = evaluation;

    let summary = '';

    // 房屋信息
    if (houseInfo && houseInfo.name) {
      summary += '【' + houseInfo.name + '】风水评估摘要\n';
    } else {
      summary += '【风水评估摘要】\n';
    }

    // 总分与等级
    summary += '综合评分：' + totalScore + '分 — ' + level + '\n';

    // 动气局
    if (layoutType) {
      summary += '动气局：' + layoutType.name + '（基础分' + layoutType.baseScore + '）\n';
    }

    // 优势
    if (bonuses && bonuses.length > 0) {
      const bonusNames = bonuses.map(b => b.name).join('、');
      summary += '有利因素：' + bonusNames + '\n';
    }

    // 需要注意
    if (penalties && penalties.length > 0) {
      const penaltyNames = penalties.map(p => p.name).join('、');
      summary += '需注意：' + penaltyNames + '\n';
    }

    // 结论
    if (totalScore >= 80) {
      summary += '结论：风水极佳，值得优先考虑。';
    } else if (totalScore >= 65) {
      summary += '结论：风水良好，整体适宜。';
    } else if (totalScore >= 50) {
      summary += '结论：风水一般，可考虑但需注意。';
    } else {
      summary += '结论：风水欠佳，建议慎重考虑。';
    }

    return summary;
  },

  /**
   * 格式化方位显示
   * @param {number} degrees - 度数（0-360）
   * @returns {string} 格式化后的方位字符串，如 "北(坎) 15°"
   */
  formatDirection(degrees) {
    if (degrees == null || isNaN(degrees)) {
      return '未知方位';
    }

    let normalized = ((degrees % 360) + 360) % 360;
    const trigramInfo = this.degreesToTrigram(normalized);
    return trigramInfo.direction + '(' + trigramInfo.trigram + ') ' + Math.round(normalized) + '°';
  },

  // ==================== 地理计算工具（私有） ====================

  /**
   * Haversine 公式计算两点间距离（单位：千米）
   * @param {number} lng1 - 点1经度
   * @param {number} lat1 - 点1纬度
   * @param {number} lng2 - 点2经度
   * @param {number} lat2 - 点2纬度
   * @returns {number} 距离（千米）
   * @private
   */
  _haversineDistance(lng1, lat1, lng2, lat2) {
    const R = 6371; // 地球半径（千米）
    const toRad = (deg) => deg * Math.PI / 180;

    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);

    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
              Math.sin(dLng / 2) * Math.sin(dLng / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }
};

// ==================== 全局导出 ====================

/** 全局风水评估引擎对象 */
window.FengShuiEngine = FengShuiEngine;

console.log('[FengShuiEngine] 风水评估引擎模块已加载');