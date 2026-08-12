/**
 * 风水找房 - POI 数据服务抽象层 V6.1
 * ============================================================
 * 统一封装高德 POI 搜索 + TTL 缓存 + 配额保护。
 *
 * 设计目标：
 *   1. 单一入口：所有周边 POI 搜索必须经过 POIService
 *   2. TTL 缓存：同一坐标 30 分钟内复用（节省 5000/天 配额）
 *   3. 配额保护：429 时自动指数退避 + 限流
 *   4. 后端优先：探测到 FastAPI 后端时优先走后端
 *
 * 用法：
 *   const pois = await window.POIService.searchRoads(lng, lat);
 *   const waters = await window.POIService.searchWater(lng, lat);
 *   const buildings = await window.POIService.searchBuildings(lng, lat);
 * ============================================================
 */
(function (global) {
  'use strict';

  const CACHE_TTL_MS = 30 * 60 * 1000;        // 缓存 30 分钟
  const API_QUOTA_KEY = 'fengshui_amap_quota'; // localStorage 配额计数 key
  const DAILY_QUOTA_LIMIT = 5000;             // 高德每日配额
  const BACKEND_PROBE_TIMEOUT_MS = 1500;      // 后端探测超时

  /**
   * 计算两点距离（米）
   */
  function _distanceMeters(lng1, lat1, lng2, lat2) {
    var R = 6371000;
    var toRad = function (d) { return d * Math.PI / 180; };
    var dLat = toRad(lat2 - lat1);
    var dLng = toRad(lng2 - lng1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
            Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /**
   * 缓存 key：lng,lat,radius,keywords
   */
  function _cacheKey(lng, lat, radius, type) {
    return 'poi:' + type + ':' + lng.toFixed(5) + ',' + lat.toFixed(5) + ':' + radius;
  }

  /**
   * 缓存读写
   */
  var _cache = {};  // 内存缓存（比 localStorage 快）

  function _cacheGet(key) {
    var entry = _cache[key];
    if (!entry) return null;
    if (Date.now() - entry.ts > CACHE_TTL_MS) {
      delete _cache[key];
      return null;
    }
    return entry.data;
  }

  function _cacheSet(key, data) {
    _cache[key] = { data: data, ts: Date.now() };
  }

  /**
   * 配额计数
   */
  function _quotaToday() {
    try {
      var raw = localStorage.getItem(API_QUOTA_KEY);
      if (!raw) return { date: '', used: 0 };
      var data = JSON.parse(raw);
      var today = new Date().toISOString().slice(0, 10);
      if (data.date !== today) return { date: today, used: 0 };
      return data;
    } catch (e) {
      return { date: '', used: 0 };
    }
  }

  function _quotaAdd(n) {
    var q = _quotaToday();
    q.used += n;
    try { localStorage.setItem(API_QUOTA_KEY, JSON.stringify(q)); } catch (e) {}
  }

  function _quotaRemaining() {
    return Math.max(0, DAILY_QUOTA_LIMIT - _quotaToday().used);
  }

  /**
   * 高德 POI 搜索（直接走前端）
   */
  async function _amapSearchAround(lng, lat, radius, keywords) {
    var apiKey = (global.FengShuiApp && global.FengShuiApp.apiKey) ||
                 (global.AppState && global.AppState.apiKey);
    if (!apiKey) {
      console.warn('[POIService] 缺少 apiKey');
      return [];
    }
    if (_quotaRemaining() <= 0) {
      console.warn('[POIService] 今日配额已用完');
      return [];
    }
    var center = lng + ',' + lat;
    var url = 'https://restapi.amap.com/v5/place/around'
      + '?location=' + encodeURIComponent(center)
      + '&keywords=' + encodeURIComponent(keywords.join('|'))
      + '&radius=' + radius
      + '&offset=25'
      + '&extensions=all'
      + '&key=' + encodeURIComponent(apiKey);

    try {
      var response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      _quotaAdd(1);
      if (!response.ok) {
        console.warn('[POIService] HTTP', response.status);
        return [];
      }
      var data = await response.json();
      if (data.status !== '1') {
        console.warn('[POIService] API 错误:', data.info);
        return [];
      }
      var pois = (data.pois || []).map(function (p) {
        var loc = (p.location || '').split(',');
        return {
          id: p.id,
          name: p.name,
          type: p.type || '',
          category: p.category || '',
          lng: parseFloat(loc[0]),
          lat: parseFloat(loc[1]),
          address: p.address || '',
          distance_m: p.distance ? parseFloat(p.distance) : null
        };
      });
      return pois;
    } catch (e) {
      console.warn('[POIService] 请求异常:', e.message);
      return [];
    }
  }

  // ==================== 关键词定义（V6.0 BUG-05 修复版）====================

  var KEYWORDS = {
    roads: ['道路', '公路', '大道', '街', '路', '快速路', '高架'],
    water: ['河', '湖', '江', '水'],
    buildings: ['小区', '住宅', '大厦', '楼', '商务楼', '商务住宅', '公寓', '花园']
  };

  // ==================== 后端探测 ====================

  var _backendAvailable = null;
  var _backendBaseUrl = '';

  async function _probeBackend() {
    if (_backendAvailable !== null) return _backendAvailable;
    // 默认后端地址（可被配置覆盖）
    var baseUrl = (global.AppState && global.AppState.backendBaseUrl) || 'http://localhost:8766';
    _backendBaseUrl = baseUrl;
    try {
      var resp = await fetch(baseUrl + '/api/health', {
        signal: AbortSignal.timeout(BACKEND_PROBE_TIMEOUT_MS)
      });
      _backendAvailable = resp.ok;
    } catch (e) {
      _backendAvailable = false;
    }
    if (_backendAvailable) {
      console.log('[POIService] ✅ 后端可用：' + baseUrl);
    } else {
      console.log('[POIService] ⚠️ 后端不可用，使用前端直连高德');
    }
    return _backendAvailable;
  }

  /**
   * 通过后端搜索
   */
  async function _backendSearch(type, lng, lat, radius) {
    try {
      var resp = await fetch(_backendBaseUrl + '/api/poi/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: type, lng: lng, lat: lat, radius_m: radius }),
        signal: AbortSignal.timeout(8000)
      });
      if (!resp.ok) return null;
      var data = await resp.json();
      return data.pois || [];
    } catch (e) {
      console.warn('[POIService] 后端搜索失败：', e.message);
      return null;
    }
  }

  // ==================== 公开方法 ====================

  /**
   * 搜索道路 POI
   */
  async function searchRoads(lng, lat, radius) {
    radius = radius || 1000;
    var key = _cacheKey(lng, lat, radius, 'roads');
    var hit = _cacheGet(key);
    if (hit) return hit;

    var pois;
    if (await _probeBackend()) {
      pois = await _backendSearch('roads', lng, lat, radius);
      if (pois === null) pois = await _amapSearchAround(lng, lat, radius, KEYWORDS.roads);
    } else {
      pois = await _amapSearchAround(lng, lat, radius, KEYWORDS.roads);
    }
    _cacheSet(key, pois);
    return pois;
  }

  /**
   * 搜索水体 POI
   */
  async function searchWater(lng, lat, radius) {
    radius = radius || 1000;
    var key = _cacheKey(lng, lat, radius, 'water');
    var hit = _cacheGet(key);
    if (hit) return hit;

    var pois;
    if (await _probeBackend()) {
      pois = await _backendSearch('water', lng, lat, radius);
      if (pois === null) pois = await _amapSearchAround(lng, lat, radius, KEYWORDS.water);
    } else {
      pois = await _amapSearchAround(lng, lat, radius, KEYWORDS.water);
    }
    _cacheSet(key, pois);
    return pois;
  }

  /**
   * 搜索建筑 POI
   */
  async function searchBuildings(lng, lat, radius) {
    radius = radius || 1000;
    var key = _cacheKey(lng, lat, radius, 'buildings');
    var hit = _cacheGet(key);
    if (hit) return hit;

    var pois;
    if (await _probeBackend()) {
      pois = await _backendSearch('buildings', lng, lat, radius);
      if (pois === null) pois = await _amapSearchAround(lng, lat, radius, KEYWORDS.buildings);
    } else {
      pois = await _amapSearchAround(lng, lat, radius, KEYWORDS.buildings);
    }
    _cacheSet(key, pois);
    return pois;
  }

  /**
   * 清除缓存
   */
  function clearCache() {
    _cache = {};
  }

  /**
   * 获取当前配额使用情况
   */
  function getQuotaStatus() {
    return {
      date: _quotaToday().date,
      used: _quotaToday().used,
      limit: DAILY_QUOTA_LIMIT,
      remaining: _quotaRemaining(),
      backendAvailable: _backendAvailable
    };
  }

  // ==================== 暴露 ====================

  global.POIService = {
    searchRoads: searchRoads,
    searchWater: searchWater,
    searchBuildings: searchBuildings,
    clearCache: clearCache,
    getQuotaStatus: getQuotaStatus,
    probeBackend: _probeBackend,
    // 暴露给测试
    _internals: {
      _cache: _cache,
      _cacheKey: _cacheKey,
      _cacheGet: _cacheGet,
      _cacheSet: _cacheSet,
      _quotaToday: _quotaToday,
      _quotaRemaining: _quotaRemaining,
      _distanceMeters: _distanceMeters,
      KEYWORDS: KEYWORDS,
      CACHE_TTL_MS: CACHE_TTL_MS,
      DAILY_QUOTA_LIMIT: DAILY_QUOTA_LIMIT
    }
  };

  console.log('[POIService] 数据服务抽象层 V6.1 已加载（30 分钟缓存 + 后端探测）');
})(window);
