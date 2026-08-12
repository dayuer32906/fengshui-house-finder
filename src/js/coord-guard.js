/**
 * 坐标防御工具 V6.0
 * ============================================================
 * 提供统一的坐标校验、范围校验、安全写入 map 三个能力。
 * 用于修复 BUG-01（flyToLocation NaN 崩溃）。
 *
 * 用法：
 *   if (!window.CoordGuard.isValidLngLat(lng, lat)) return;
 *   window.CoordGuard.safeSetCenter(map, lng, lat);
 * ============================================================
 */
(function (global) {
  'use strict';

  /**
   * 校验经纬度是否合法
   * @param {number|string} lng
   * @param {number|string} lat
   * @returns {boolean} true=合法，false=非法
   */
  function isValidLngLat(lng, lat) {
    var lngN = Number(lng);
    var latN = Number(lat);
    if (!isFinite(lngN) || !isFinite(latN)) return false;
    if (lngN < -180 || lngN > 180) return false;
    if (latN < -90 || latN > 90) return false;
    // 0,0 视为无效（中国范围）
    if (Math.abs(lngN) < 1e-6 && Math.abs(latN) < 1e-6) return false;
    return true;
  }

  /**
   * 安全设置地图中心（先校验，再写入）
   * @param {AMap.Map} map
   * @param {number} lng
   * @param {number} lat
   * @returns {boolean} true=成功，false=被拦截
   */
  function safeSetCenter(map, lng, lat) {
    if (!map || typeof map.setCenter !== 'function') return false;
    if (!isValidLngLat(lng, lat)) {
      console.warn('[CoordGuard] setCenter 被拦截：坐标非法 lng=' + lng + ' lat=' + lat);
      return false;
    }
    try {
      map.setCenter([Number(lng), Number(lat)]);
      return true;
    } catch (e) {
      console.error('[CoordGuard] setCenter 异常:', e.message);
      return false;
    }
  }

  /**
   * 安全设置地图缩放
   * @param {AMap.Map} map
   * @param {number} zoom
   * @returns {boolean}
   */
  function safeSetZoom(map, zoom) {
    if (!map || typeof map.setZoom !== 'function') return false;
    var z = Number(zoom);
    if (!isFinite(z) || z < 1 || z > 20) {
      console.warn('[CoordGuard] setZoom 被拦截：缩放非法 zoom=' + zoom);
      return false;
    }
    try {
      map.setZoom(z);
      return true;
    } catch (e) {
      console.error('[CoordGuard] setZoom 异常:', e.message);
      return false;
    }
  }

  /**
   * 安全原子操作：setZoomAndCenter
   * @param {AMap.Map} map
   * @param {number} zoom
   * @param {number} lng
   * @param {number} lat
   * @returns {boolean}
   */
  function safeSetZoomAndCenter(map, zoom, lng, lat) {
    if (!map || typeof map.setZoomAndCenter !== 'function') return false;
    if (!isValidLngLat(lng, lat)) {
      console.warn('[CoordGuard] setZoomAndCenter 被拦截：坐标非法');
      return false;
    }
    var z = Number(zoom);
    if (!isFinite(z) || z < 1 || z > 20) {
      console.warn('[CoordGuard] setZoomAndCenter 被拦截：缩放非法');
      return false;
    }
    try {
      map.setZoomAndCenter(z, [Number(lng), Number(lat)]);
      return true;
    } catch (e) {
      console.error('[CoordGuard] setZoomAndCenter 异常:', e.message);
      return false;
    }
  }

  /**
   * 解析 "name|lng|lat" 格式的 key
   * @param {string} commKey
   * @returns {{name:string, lng:number, lat:number, valid:boolean}}
   */
  function parseCommunityKey(commKey) {
    var result = { name: '', lng: NaN, lat: NaN, valid: false };
    if (typeof commKey !== 'string' || commKey.length === 0) return result;
    try {
      var decoded = decodeURIComponent(commKey);
      var parts = decoded.split('|');
      if (parts.length < 3) return result;
      result.name = parts[0];
      result.lng = parseFloat(parts[1]);
      result.lat = parseFloat(parts[2]);
      result.valid = isValidLngLat(result.lng, result.lat);
    } catch (e) {
      return result;
    }
    return result;
  }

  // 暴露到全局（兼容 window 和 global）
  if (typeof window !== 'undefined') {
    window.CoordGuard = {
      isValidLngLat: isValidLngLat,
      safeSetCenter: safeSetCenter,
      safeSetZoom: safeSetZoom,
      safeSetZoomAndCenter: safeSetZoomAndCenter,
      parseCommunityKey: parseCommunityKey
    };
  }
  global.CoordGuard = window.CoordGuard;
})(typeof window !== 'undefined' ? window : this);
