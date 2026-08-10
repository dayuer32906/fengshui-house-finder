/**
 * 风水找房 - 小区周边环境分析模块
 * 负责：周边道路、水体、建筑分析，为风水评估引擎提供输入数据
 * 版本：V1.0
 *
 * 依赖：window.FengShuiApp（AppState + apiKey）、window.FengShuiEngine（方位计算）
 * 对外暴露：window.SurroundingAnalysis
 */

const SurroundingAnalysis = {

  /**
   * 带超时的 fetch 封装
   * @param {string} url - 请求地址
   * @param {number} timeoutMs - 超时毫秒数
   * @returns {Promise<Response>}
   * @private
   */
  _fetchWithTimeout(url, timeoutMs = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(function() { controller.abort(); }, timeoutMs);
    return fetch(url, { signal: controller.signal }).finally(function() { clearTimeout(timer); });
  },

  // ==================== 数据缓存 ====================

  /** @type {Map<string, {data: Object, timestamp: number}>} 分析结果缓存 */
  _cache: new Map(),

  /** 缓存有效期（毫秒）：30分钟 */
  CACHE_TTL: 30 * 60 * 1000,

  /**
   * 从缓存中获取分析结果
   * @param {string} communityId - 小区唯一标识
   * @returns {Object|null} 缓存的分析数据，过期或不存在时返回 null
   */
  getCached(communityId) {
    if (!communityId) return null;
    const cached = this._cache.get(communityId);
    if (cached && (Date.now() - cached.timestamp < this.CACHE_TTL)) {
      console.log('[SurroundingAnalysis] 命中缓存:', communityId);
      return cached.data;
    }
    return null;
  },

  /**
   * 将分析结果写入缓存
   * @param {string} communityId - 小区唯一标识
   * @param {Object} data - 分析结果数据
   */
  setCache(communityId, data) {
    if (!communityId || !data) return;
    this._cache.set(communityId, { data, timestamp: Date.now() });
    // 限制缓存大小，超过50条时清理最旧的
    if (this._cache.size > 50) {
      const oldestKey = this._cache.keys().next().value;
      this._cache.delete(oldestKey);
    }
  },

  // ==================== 1. 周边道路分析 ====================

  /**
   * 分析小区周边道路形态（反弓/顺弓/路冲）
   * 使用高德 Web API 周边搜索获取道路 POI
   * @param {number} communityLng - 小区经度
   * @param {number} communityLat - 小区纬度
   * @param {string} apiKey - 高德 API Key
   * @returns {Promise<Object>} 道路分析结果
   */
  async analyzeRoads(communityLng, communityLat, apiKey) {
    if (!apiKey) {
      console.warn('[SurroundingAnalysis] analyzeRoads: 缺少 apiKey');
      return { roads: [], hasShaQi: false, shaQiDetails: [] };
    }

    const center = communityLng + ',' + communityLat;
    const url = 'https://restapi.amap.com/v5/place/around'
      + '?location=' + encodeURIComponent(center)
      + '&keywords=道路'
      + '&radius=500'
      + '&offset=20'
      + '&key=' + encodeURIComponent(apiKey);

    try {
      const response = await this._fetchWithTimeout(url, 8000);
      if (!response.ok) {
        console.warn('[SurroundingAnalysis] 道路搜索请求失败，HTTP:', response.status);
        return { roads: [], hasShaQi: false, shaQiDetails: [] };
      }

      const data = await response.json();
      if (data.status !== '1') {
        console.warn('[SurroundingAnalysis] 道路搜索 API 返回错误:', data.info);
        return { roads: [], hasShaQi: false, shaQiDetails: [] };
      }

      const pois = data.pois || [];
      const roads = [];
      const shaQiDetails = [];
      let hasShaQi = false;

      // 分析每条道路
      for (const poi of pois) {
        // 解析坐标：高德 API 返回 "lng,lat" 字符串
        const locParts = poi.location ? poi.location.split(',') : [];
        const roadLng = parseFloat(locParts[0]);
        const roadLat = parseFloat(locParts[1]);

        if (isNaN(roadLng) || isNaN(roadLat)) continue;

        // 计算道路相对于小区的方位角
        const bearing = this._getBearing(
          [communityLng, communityLat],
          [roadLng, roadLat]
        );

        // 计算距离
        const distance = poi.distance || this._haversineDistance(
          communityLng, communityLat, roadLng, roadLat
        );

        // 判断道路形态
        const roadType = this._classifyRoadType(poi, bearing, distance);
        const road = {
          name: poi.name || '未知道路',
          type: roadType,
          points: [[roadLng, roadLat]],
          distance: typeof distance === 'number' ? Math.round(distance) : 0,
          bearing: Math.round(bearing),
          address: poi.address || ''
        };
        roads.push(road);

        // 检查是否有煞气
        if (roadType === 'fanGong') {
          hasShaQi = true;
          shaQiDetails.push({
            type: 'fanGongShui',
            roadName: road.name,
            description: '道路「' + road.name + '」呈反弓形，距小区约' + road.distance + '米，形成反弓煞',
            severity: distance < 100 ? 'high' : 'medium'
          });
        } else if (roadType === 'luChong') {
          hasShaQi = true;
          shaQiDetails.push({
            type: 'luChong',
            roadName: road.name,
            description: '道路「' + road.name + '」直冲小区，距小区约' + road.distance + '米，形成路冲煞',
            severity: distance < 100 ? 'high' : 'medium'
          });
        }
      }

      console.log('[SurroundingAnalysis] 道路分析完成，共', roads.length, '条道路，煞气:', hasShaQi);
      return { roads, hasShaQi, shaQiDetails };

    } catch (err) {
      console.error('[SurroundingAnalysis] 道路分析异常:', err);
      return { roads: [], hasShaQi: false, shaQiDetails: [] };
    }
  },

  /**
   * 根据道路 POI 信息判断道路形态
   * @param {Object} poi - 道路 POI 数据
   * @param {number} bearing - 方位角
   * @param {number} distance - 距离（米）
   * @returns {string} 'fanGong' | 'shunGong' | 'luChong' | 'normal'
   * @private
   */
  _classifyRoadType(poi, bearing, distance) {
    const name = (poi.name || '').toLowerCase();
    const address = (poi.address || '').toLowerCase();

    // 路冲判定：道路名称包含"直冲"、"对冲"关键词，或距离很近且方位正对
    if (name.includes('直冲') || name.includes('对冲') || address.includes('直冲')) {
      return 'luChong';
    }

    // 反弓判定：道路名称包含"弯"、"弧"、"弓"关键词
    if (name.includes('反弓') || name.includes('弓形') || address.includes('弯')) {
      return 'fanGong';
    }

    // 顺弓判定：道路名称包含"环"、"绕"、"抱"等聚合词
    if (name.includes('环') || name.includes('绕') || name.includes('抱')) {
      return 'shunGong';
    }

    // 近距离路冲：距离小于50米，且方位角接近0/90/180/270（正对方向）
    if (distance < 50) {
      const normalizedBearing = ((bearing % 360) + 360) % 360;
      const isCardinal = [0, 90, 180, 270].some(d =>
        Math.abs(normalizedBearing - d) < 15
      );
      if (isCardinal) {
        return 'luChong';
      }
    }

    return 'normal';
  },

  // ==================== 2. 周边水体分析 ====================

  /**
   * 分析小区周边水体分布
   * 判断水体方位、来水/去水、零正神关系
   * @param {number} communityLng - 小区经度
   * @param {number} communityLat - 小区纬度
   * @param {string} apiKey - 高德 API Key
   * @returns {Promise<Object>} 水体分析结果
   */
  async analyzeWater(communityLng, communityLat, apiKey) {
    if (!apiKey) {
      console.warn('[SurroundingAnalysis] analyzeWater: 缺少 apiKey');
      return { waterBodies: [], zeroPositiveCheck: { zeroGodWater: false, positiveGodWater: false }, hasIssue: false };
    }

    const center = communityLng + ',' + communityLat;
    const url = 'https://restapi.amap.com/v5/place/around'
      + '?location=' + encodeURIComponent(center)
      + '&keywords=河|湖|江|水'
      + '&radius=1000'
      + '&offset=20'
      + '&key=' + encodeURIComponent(apiKey);

    try {
      const response = await this._fetchWithTimeout(url, 8000);
      if (!response.ok) {
        console.warn('[SurroundingAnalysis] 水体搜索请求失败，HTTP:', response.status);
        return { waterBodies: [], zeroPositiveCheck: { zeroGodWater: false, positiveGodWater: false }, hasIssue: false };
      }

      const data = await response.json();
      if (data.status !== '1') {
        console.warn('[SurroundingAnalysis] 水体搜索 API 返回错误:', data.info);
        return { waterBodies: [], zeroPositiveCheck: { zeroGodWater: false, positiveGodWater: false }, hasIssue: false };
      }

      const pois = data.pois || [];
      const waterBodies = [];
      let hasZeroGodWater = false;
      let hasPositiveGodWater = false;
      let hasIssue = false;

      // 获取风水引擎（用于零正神判断）
      const engine = window.FengShuiEngine;

      for (const poi of pois) {
        const locParts = poi.location ? poi.location.split(',') : [];
        const waterLng = parseFloat(locParts[0]);
        const waterLat = parseFloat(locParts[1]);

        if (isNaN(waterLng) || isNaN(waterLat)) continue;

        // 计算水体相对于小区的方位角
        const bearing = this._getBearing(
          [communityLng, communityLat],
          [waterLng, waterLat]
        );

        // 计算距离
        const distance = poi.distance || this._haversineDistance(
          communityLng, communityLat, waterLng, waterLat
        );

        // 判断水体类型
        const name = (poi.name || '').toLowerCase();
        const address = (poi.address || '').toLowerCase();
        let waterType = 'other';
        if (name.includes('河') || name.includes('江') || name.includes('溪') || name.includes('沟')) {
          waterType = 'river';
        } else if (name.includes('湖') || name.includes('池') || name.includes('塘') || name.includes('潭')) {
          waterType = 'lake';
        } else if (name.includes('海') || name.includes('湾') || name.includes('港')) {
          waterType = 'sea';
        }

        // 获取方位卦象信息
        let direction = '';
        let trigram = '';
        if (engine && engine.degreesToTrigram) {
          const trigramInfo = engine.degreesToTrigram(bearing);
          direction = trigramInfo.direction || '';
          trigram = trigramInfo.trigram || '';
        }

        // 零正神判断
        let zeroPositive = 'neutral';
        if (engine && engine.checkZeroPositive) {
          const zpInfo = engine.checkZeroPositive(bearing);
          zeroPositive = zpInfo.type || 'neutral';
          if (zeroPositive === 'zeroGod') {
            hasZeroGodWater = true;
          } else if (zeroPositive === 'positiveGod') {
            hasPositiveGodWater = true;
          }
        }

        const waterBody = {
          name: poi.name || '未知水体',
          direction: direction,
          trigram: trigram,
          distance: typeof distance === 'number' ? Math.round(distance) : 0,
          bearing: Math.round(bearing),
          type: waterType,
          zeroPositive: zeroPositive,
          address: poi.address || ''
        };
        waterBodies.push(waterBody);
      }

      // 正神方见水为凶
      hasIssue = hasPositiveGodWater;

      console.log('[SurroundingAnalysis] 水体分析完成，共', waterBodies.length, '处水体，'
        + '零神方水:', hasZeroGodWater, '正神方水:', hasPositiveGodWater);

      return {
        waterBodies,
        zeroPositiveCheck: {
          zeroGodWater: hasZeroGodWater,
          positiveGodWater: hasPositiveGodWater
        },
        hasIssue
      };

    } catch (err) {
      console.error('[SurroundingAnalysis] 水体分析异常:', err);
      return { waterBodies: [], zeroPositiveCheck: { zeroGodWater: false, positiveGodWater: false }, hasIssue: false };
    }
  },

  // ==================== 3. 周边建筑分析（青龙白虎判断） ====================

  /**
   * 分析周边建筑，用于青龙白虎关系判断
   * 根据门朝向将建筑分为左侧（青龙方）和右侧（白虎方）
   * @param {number} communityLng - 小区经度
   * @param {number} communityLat - 小区纬度
   * @param {number} doorDirection - 门朝向度数（0-360，正北为0）
   * @param {string} apiKey - 高德 API Key
   * @returns {Promise<Object>} 建筑分析结果
   */
  async analyzeBuildings(communityLng, communityLat, doorDirection, apiKey) {
    if (!apiKey) {
      console.warn('[SurroundingAnalysis] analyzeBuildings: 缺少 apiKey');
      return { leftBuildings: [], rightBuildings: [], dragonTiger: { dragonStronger: false, tigerStronger: false } };
    }

    const center = communityLng + ',' + communityLat;
    const url = 'https://restapi.amap.com/v5/place/around'
      + '?location=' + encodeURIComponent(center)
      + '&keywords=小区|住宅|大厦|楼'
      + '&radius=500'
      + '&offset=25'
      + '&extensions=all'
      + '&key=' + encodeURIComponent(apiKey);

    try {
      const response = await this._fetchWithTimeout(url, 8000);
      if (!response.ok) {
        console.warn('[SurroundingAnalysis] 建筑搜索请求失败，HTTP:', response.status);
        return { leftBuildings: [], rightBuildings: [], dragonTiger: { dragonStronger: false, tigerStronger: false } };
      }

      const data = await response.json();
      if (data.status !== '1') {
        console.warn('[SurroundingAnalysis] 建筑搜索 API 返回错误:', data.info);
        return { leftBuildings: [], rightBuildings: [], dragonTiger: { dragonStronger: false, tigerStronger: false } };
      }

      const pois = data.pois || [];
      const leftBuildings = [];
      const rightBuildings = [];

      // 获取青龙/白虎方位范围
      const { dragonCenter, tigerCenter } = getDragonTigerDirections(doorDirection || 0);

      // 获取风水引擎（用于方位判断）
      const engine = window.FengShuiEngine;

      for (const poi of pois) {
        const locParts = poi.location ? poi.location.split(',') : [];
        const bldLng = parseFloat(locParts[0]);
        const bldLat = parseFloat(locParts[1]);

        if (isNaN(bldLng) || isNaN(bldLat)) continue;

        // 计算建筑相对于小区的方位角
        const bearing = this._getBearing(
          [communityLng, communityLat],
          [bldLng, bldLat]
        );

        // 计算距离
        const distance = poi.distance || this._haversineDistance(
          communityLng, communityLat, bldLng, bldLat
        );

        // 获取建筑高度信息
        let height = 0;
        // 尝试从扩展信息中获取建筑高度
        if (poi.biz_ext && poi.biz_ext.rating) {
          // biz_ext 可能包含一些评分信息，但不一定有高度
        }
        // 从名称中粗略推断高度（如 "XX大厦" 通常较高）
        const name = (poi.name || '');
        if (name.includes('大厦') || name.includes('中心') || name.includes('广场')) {
          height = 60; // 估算高层建筑约60米
        } else if (name.includes('高层') || name.includes('公寓')) {
          height = 45;
        } else if (name.includes('住宅') || name.includes('小区') || name.includes('花园')) {
          height = 30;
        } else if (name.includes('别墅') || name.includes('洋房')) {
          height = 12;
        } else {
          height = 20; // 默认中等高度
        }

        // 判断建筑在青龙方还是白虎方
        const side = this._getBuildingSide(bearing, dragonCenter, tigerCenter);

        const building = {
          name: poi.name || '未知建筑',
          distance: typeof distance === 'number' ? Math.round(distance) : 0,
          bearing: Math.round(bearing),
          height: height,
          type: poi.type || '',
          address: poi.address || '',
          side: side
        };

        if (side === 'left') {
          leftBuildings.push(building);
        } else if (side === 'right') {
          rightBuildings.push(building);
        }
        // 前方和后方的建筑不纳入青龙白虎判断，但保留在原始数据中（此处忽略）
      }

      // 判断青龙白虎关系
      const dragonTiger = this._evaluateDragonTiger(leftBuildings, rightBuildings);

      console.log('[SurroundingAnalysis] 建筑分析完成，青龙方:', leftBuildings.length,
        '个，白虎方:', rightBuildings.length, '个');

      return { leftBuildings, rightBuildings, dragonTiger };

    } catch (err) {
      console.error('[SurroundingAnalysis] 建筑分析异常:', err);
      return { leftBuildings: [], rightBuildings: [], dragonTiger: { dragonStronger: false, tigerStronger: false } };
    }
  },

  /**
   * 判断建筑在青龙方还是白虎方
   * @param {number} bearing - 建筑相对于小区的方位角
   * @param {number} dragonCenter - 青龙方中心方位角
   * @param {number} tigerCenter - 白虎方中心方位角
   * @returns {string} 'left' | 'right' | 'other'
   * @private
   */
  _getBuildingSide(bearing, dragonCenter, tigerCenter) {
    // 计算方位角与青龙中心的角度差
    const dragonDiff = this._angleDiff(bearing, dragonCenter);
    // 计算方位角与白虎中心的角度差
    const tigerDiff = this._angleDiff(bearing, tigerCenter);

    // 判断是否在青龙方 ±45度范围内
    if (dragonDiff <= 45) {
      return 'left';
    }

    // 判断是否在白虎方 ±45度范围内
    if (tigerDiff <= 45) {
      return 'right';
    }

    return 'other';
  },

  /**
   * 评估青龙白虎关系
   * @param {Array} leftBuildings - 青龙方建筑列表
   * @param {Array} rightBuildings - 白虎方建筑列表
   * @returns {Object} 青龙白虎评估结果
   * @private
   */
  _evaluateDragonTiger(leftBuildings, rightBuildings) {
    // 计算青龙方最高建筑高度
    let leftMaxHeight = 0;
    if (leftBuildings.length > 0) {
      leftMaxHeight = Math.max(...leftBuildings.map(b => b.height || 0));
    }

    // 计算白虎方最高建筑高度
    let rightMaxHeight = 0;
    if (rightBuildings.length > 0) {
      rightMaxHeight = Math.max(...rightBuildings.map(b => b.height || 0));
    }

    // 青龙宜高、白虎宜低
    const heightRatio = leftMaxHeight > 0 ? rightMaxHeight / leftMaxHeight : 999;
    const dragonStronger = leftMaxHeight > rightMaxHeight && leftMaxHeight > 0;
    const tigerStronger = rightMaxHeight > leftMaxHeight && rightMaxHeight > 0;
    const balanced = Math.abs(leftMaxHeight - rightMaxHeight) < 5;

    return {
      leftMaxHeight,
      rightMaxHeight,
      dragonStronger,
      tigerStronger,
      balanced,
      // 白虎过堂：白虎方明显高于青龙方（白虎高度超过青龙1.2倍）
      hasBaiHuGuoTang: tigerStronger && heightRatio > 1.2,
      // 青龙有力：青龙方有建筑且高于白虎
      dragonPowerful: dragonStronger && leftMaxHeight > 0 && rightMaxHeight > 0
    };
  },

  // ==================== 4. 综合周边分析 ====================

  /**
   * 对小区进行完整周边环境分析
   * 并行执行道路、水体、建筑分析，整合结果
   * @param {Object} community - 小区数据对象 {id, name, lng, lat, ...}
   * @param {string} apiKey - 高德 API Key（可选，不传则从全局状态获取）
   * @param {number} [doorDirection] - 门朝向度数（0-360），不传则默认0
   * @returns {Promise<Object>} 完整周边分析结果
   */
  async analyzeCommunity(community, apiKey, doorDirection) {
    if (!community) {
      console.warn('[SurroundingAnalysis] analyzeCommunity: 缺少小区数据');
      return null;
    }

    const key = apiKey || (window.FengShuiApp && window.FengShuiApp.state.apiKey);
    if (!key) {
      console.warn('[SurroundingAnalysis] analyzeCommunity: 缺少 API Key');
      return null;
    }

    const communityId = community.id || (community.name + '_' + community.lng + '_' + community.lat);

    // 检查缓存
    const cached = this.getCached(communityId);
    if (cached) {
      console.log('[SurroundingAnalysis] 使用缓存的分析结果:', community.name || communityId);
      return cached;
    }

    console.log('[SurroundingAnalysis] 开始分析小区:', community.name || communityId);

    try {
      // 并行执行道路、水体、建筑分析
      const [roadResult, waterResult, buildingResult] = await Promise.all([
        this.analyzeRoads(community.lng, community.lat, key),
        this.analyzeWater(community.lng, community.lat, key),
        this.analyzeBuildings(community.lng, community.lat, doorDirection || 0, key)
      ]);

      // 整合结果
      const result = {
        community: {
          id: community.id || '',
          name: community.name || '',
          lng: community.lng,
          lat: community.lat
        },
        roadAnalysis: roadResult,
        waterAnalysis: waterResult,
        buildingAnalysis: buildingResult,
        timestamp: Date.now(),
        // 汇总：是否存在影响风水的周边问题
        summary: {
          hasRoadIssue: roadResult.hasShaQi,
          hasWaterIssue: waterResult.hasIssue,
          hasDragonTigerIssue: buildingResult.dragonTiger && buildingResult.dragonTiger.hasBaiHuGuoTang,
          totalIssues: (roadResult.hasShaQi ? 1 : 0)
            + (waterResult.hasIssue ? 1 : 0)
            + (buildingResult.dragonTiger && buildingResult.dragonTiger.hasBaiHuGuoTang ? 1 : 0)
        }
      };

      // 写入缓存
      this.setCache(communityId, result);

      console.log('[SurroundingAnalysis] 小区分析完成:', community.name,
        '| 道路:', roadResult.roads.length, '条',
        '| 水体:', waterResult.waterBodies.length, '处',
        '| 建筑:', buildingResult.leftBuildings.length + buildingResult.rightBuildings.length, '栋');

      return result;

    } catch (err) {
      console.error('[SurroundingAnalysis] 综合分析异常:', err);
      return null;
    }
  },

  // ==================== 5. 地理计算工具 ====================

  /**
   * 计算两点之间的方位角（从点A看B的方向）
   * 使用球面三角公式计算大圆方位角
   * @param {number[]} pointA - [经度, 纬度]
   * @param {number[]} pointB - [经度, 纬度]
   * @returns {number} 方位角度数（0-360，正北为0，顺时针增加）
   * @private
   */
  _getBearing(pointA, pointB) {
    const [lng1, lat1] = pointA;
    const [lng2, lat2] = pointB;

    const toRad = (deg) => deg * Math.PI / 180;
    const toDeg = (rad) => rad * 180 / Math.PI;

    const lat1Rad = toRad(lat1);
    const lat2Rad = toRad(lat2);
    const deltaLng = toRad(lng2 - lng1);

    const y = Math.sin(deltaLng) * Math.cos(lat2Rad);
    const x = Math.cos(lat1Rad) * Math.sin(lat2Rad) -
              Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(deltaLng);

    let bearing = toDeg(Math.atan2(y, x));
    return ((bearing % 360) + 360) % 360;
  },

  /**
   * Haversine 公式计算两点间距离
   * @param {number} lng1 - 点1经度
   * @param {number} lat1 - 点1纬度
   * @param {number} lng2 - 点2经度
   * @param {number} lat2 - 点2纬度
   * @returns {number} 距离（米）
   * @private
   */
  _haversineDistance(lng1, lat1, lng2, lat2) {
    const R = 6371000; // 地球半径（米）
    const toRad = (deg) => deg * Math.PI / 180;

    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);

    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
              Math.sin(dLng / 2) * Math.sin(dLng / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  },

  /**
   * 计算两个角度之间的最短差（处理跨0度边界）
   * @param {number} angle1 - 角度1
   * @param {number} angle2 - 角度2
   * @returns {number} 角度差（0-180）
   * @private
   */
  _angleDiff(angle1, angle2) {
    let diff = Math.abs(((angle1 % 360) + 360) % 360 - ((angle2 % 360) + 360) % 360);
    if (diff > 180) diff = 360 - diff;
    return diff;
  },

  // ==================== 6. 缓存管理 ====================

  /**
   * 清除所有缓存
   */
  clearCache() {
    this._cache.clear();
    console.log('[SurroundingAnalysis] 缓存已清除');
  },

  /**
   * 清除指定小区的缓存
   * @param {string} communityId - 小区ID
   */
  clearCacheFor(communityId) {
    this._cache.delete(communityId);
  },

  /**
   * 获取缓存统计信息
   * @returns {Object} 缓存统计
   */
  getCacheStats() {
    const now = Date.now();
    let valid = 0;
    let expired = 0;
    this._cache.forEach((entry) => {
      if (now - entry.timestamp < this.CACHE_TTL) {
        valid++;
      } else {
        expired++;
      }
    });
    return { total: this._cache.size, valid, expired };
  }
};

// ==================== 7. 工具函数 ====================

/**
 * 根据门朝向计算青龙方和白虎方的方位中心
 * 以门朝向为前方，左侧（逆时针90度）= 青龙方，右侧（顺时针90度）= 白虎方
 * @param {number} doorDirection - 门朝向度数（0-360，正北为0）
 * @returns {{dragonCenter: number, tigerCenter: number}} 青龙/白虎中心方位角
 */
function getDragonTigerDirections(doorDirection) {
  // 青龙方（左侧）：门朝向逆时针旋转90度
  const dragonCenter = ((doorDirection - 90) % 360 + 360) % 360;
  // 白虎方（右侧）：门朝向顺时针旋转90度
  const tigerCenter = ((doorDirection + 90) % 360 + 360) % 360;
  return { dragonCenter, tigerCenter };
}

// ==================== 全局导出 ====================

/** 全局周边环境分析模块对象 */
window.SurroundingAnalysis = SurroundingAnalysis;

// 同时暴露工具函数到全局
window.getDragonTigerDirections = getDragonTigerDirections;

console.log('[SurroundingAnalysis] 周边环境分析模块已加载');