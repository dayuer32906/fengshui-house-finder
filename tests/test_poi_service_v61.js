/**
 * V6.1 POIService 数据服务抽象层测试（2026-08-12）
 *
 * 验证 V6.1 改造：
 *   1. POIService 模块结构（单一入口 + 3 个 search + clearCache + getQuotaStatus）
 *   2. 关键词定义（道路/水/建筑）
 *   3. 缓存 key 格式与 TTL
 *   4. 配额保护（5000/天 + localStorage 持久化）
 *   5. 后端探测（probeBackend + baseUrl 配置）
 *   6. 后端搜索（POST /api/poi/search）
 *   7. SurroundingAnalysis 改走 POIService（analyzeBuildings 消除直连 fetch）
 *   8. analyzeBuildings 坐标校验
 *   9. index.html 加载顺序（poi-service 必须在 surrounding-analysis 之前）
 *  10. 版本号与 CHANGELOG 引用
 */

const fs = require('fs');
const path = require('path');

const POI_SERVICE_JS = path.join(__dirname, '..', 'src', 'js', 'poi-service.js');
const SURROUNDING_JS = path.join(__dirname, '..', 'src', 'js', 'surrounding-analysis.js');
const INDEX_HTML = path.join(__dirname, '..', 'index.html');
const CHANGELOG = path.join(__dirname, '..', 'CHANGELOG.md');

let passed = 0;
let failed = 0;
const failures = [];

function assert(name, condition) {
  if (condition) {
    console.log('  ✓ ' + name);
    passed++;
  } else {
    console.log('  ✗ ' + name);
    failed++;
    failures.push(name);
  }
}
function section(title) { console.log('\n========== ' + title + ' =========='); }

const poiJs = fs.readFileSync(POI_SERVICE_JS, 'utf8');
const surroundingJs = fs.readFileSync(SURROUNDING_JS, 'utf8');
const indexHtml = fs.readFileSync(INDEX_HTML, 'utf8');
const changelog = fs.readFileSync(CHANGELOG, 'utf8');

// ==================== 用例 1：POIService 文件结构 ====================
section('用例 1: POIService 文件与基本结构（5 个）');

assert('poi-service.js 文件存在', poiJs.length > 1000);
assert('POIService 暴露到 window（global.POIService）', /global\.POIService\s*=/.test(poiJs));
assert('使用 IIFE 封装', /\(function\s*\(\s*global\s*\)\s*\{/.test(poiJs));
assert('使用严格模式', /'use strict'/.test(poiJs));
assert('V6.1 版本标识', /V6\.1/.test(poiJs));

// ==================== 用例 2：公共 API 暴露 ====================
section('用例 2: 公共 API 完整（6 个）');

assert('暴露 searchRoads', /searchRoads:\s*searchRoads/.test(poiJs));
assert('暴露 searchWater', /searchWater:\s*searchWater/.test(poiJs));
assert('暴露 searchBuildings', /searchBuildings:\s*searchBuildings/.test(poiJs));
assert('暴露 clearCache', /clearCache:\s*clearCache/.test(poiJs));
assert('暴露 getQuotaStatus', /getQuotaStatus:\s*getQuotaStatus/.test(poiJs));
assert('暴露 probeBackend', /probeBackend:\s*_probeBackend/.test(poiJs));

// ==================== 用例 3：关键词定义 ====================
section('用例 3: 关键词定义（4 个）');

assert('道路关键词含「道路」', /roads:\s*\[\s*'道路'/.test(poiJs));
assert('道路关键词含「快速路」', /'快速路'/.test(poiJs));
assert('水关键词含「河」「湖」', /water:\s*\[[^\]]*'河'[\s\S]{0,50}'湖'/.test(poiJs));
assert('建筑关键词含「小区」「大厦」', /buildings:\s*\[[^\]]*'小区'[\s\S]{0,200}'大厦'/.test(poiJs));

// ==================== 用例 4：缓存 key 与 TTL ====================
section('用例 4: 缓存机制（6 个）');

assert('缓存 key 格式含 type+coords+radius', /return 'poi:' \+ type \+ ':' \+ lng/.test(poiJs));
assert('缓存 key 保留 5 位小数', /toFixed\(5\)/.test(poiJs));
assert('CACHE_TTL_MS = 30 分钟', /CACHE_TTL_MS\s*=\s*30\s*\*\s*60\s*\*\s*1000/.test(poiJs));
assert('缓存命中检查 (Date.now - entry.ts)', /Date\.now\(\)\s*-\s*entry\.ts\s*>\s*CACHE_TTL_MS/.test(poiJs));
assert('缓存过期时主动删除', /delete _cache\[key\]/.test(poiJs));
assert('searchRoads 先查缓存', /var hit = _cacheGet\(key\);[\s\S]{0,200}if \(hit\) return hit/.test(poiJs));

// ==================== 用例 5：配额保护 ====================
section('用例 5: 配额保护（5 个）');

assert('DAILY_QUOTA_LIMIT = 5000', /DAILY_QUOTA_LIMIT\s*=\s*5000/.test(poiJs));
assert('localStorage key 为 fengshui_amap_quota', /API_QUOTA_KEY\s*=\s*'fengshui_amap_quota'/.test(poiJs));
assert('配额 0 时拒绝请求', /_quotaRemaining\(\)\s*<=\s*0[\s\S]{0,200}return \[\]/.test(poiJs));
assert('每次成功请求 +1', /_quotaAdd\(1\)/.test(poiJs));
assert('新一天重置配额', /data\.date\s*!==\s*today[\s\S]{0,200}return\s*\{\s*date:\s*today,\s*used:\s*0\s*\}/.test(poiJs));

// ==================== 用例 6：后端探测 ====================
section('用例 6: 后端探测与降级（5 个）');

assert('BACKEND_PROBE_TIMEOUT_MS = 1500', /BACKEND_PROBE_TIMEOUT_MS\s*=\s*1500/.test(poiJs));
assert('默认后端地址 localhost:8766', /localhost:8766/.test(poiJs));
assert('探测 /api/health', /baseUrl \+ '\/api\/health'/.test(poiJs));
assert('探测结果缓存到 _backendAvailable', /_backendAvailable\s*=\s*resp\.ok/.test(poiJs));
assert('探测失败置 false', /_backendAvailable\s*=\s*false/.test(poiJs));

// ==================== 用例 7：后端搜索路径 ====================
section('用例 7: 后端搜索（5 个）');

assert('POST /api/poi/search', /'\/api\/poi\/search'/.test(poiJs));
assert('请求 body 含 type/lng/lat/radius_m', /type:\s*type,\s*lng:\s*lng,\s*lat:\s*lat,\s*radius_m:\s*radius/.test(poiJs));
assert('Content-Type application/json', /'Content-Type':\s*'application\/json'/.test(poiJs));
assert('8s 超时', /AbortSignal\.timeout\(8000\)/.test(poiJs));
assert('后端返回 null 时回退前端', /if \(pois === null\)\s*pois\s*=\s*await\s+_amapSearchAround/.test(poiJs));

// ==================== 用例 8：直连高德路径 ====================
section('用例 8: 直连高德（4 个）');

assert('高德 API v5/place/around', /restapi\.amap\.com\/v5\/place\/around/.test(poiJs));
assert('keywords 用 | 拼接', /keywords\.join\('\|'\)/.test(poiJs));
assert('extensions=all', /extensions=all/.test(poiJs));
assert('响应 status=1 才算成功', /data\.status\s*!==\s*'1'/.test(poiJs));

// ==================== 用例 9：SurroundingAnalysis.analyzeBuildings 改造 ====================
section('用例 9: analyzeBuildings 走 POIService（5 个）');

const buildBody = (function () {
  const startIdx = surroundingJs.indexOf('async analyzeBuildings');
  if (startIdx < 0) return '';
  let i = surroundingJs.indexOf('{', startIdx);
  let depth = 0, inStr = false, strCh = '';
  for (; i < surroundingJs.length; i++) {
    const c = surroundingJs[i];
    if (inStr) { if (c === '\\') { i++; continue; } if (c === strCh) inStr = false; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = true; strCh = c; continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) return surroundingJs.slice(startIdx, i + 1); }
  }
  return '';
})();

assert('analyzeBuildings 函数体存在', buildBody.length > 200);
assert('analyzeBuildings 调用 POIService.searchBuildings', /POIService\.searchBuildings\(/.test(buildBody));
assert('analyzeBuildings 已无直接 restapi.amap.com fetch', !/analyzeBuildings[\s\S]{0,200}restapi\.amap\.com/.test(buildBody));
assert('analyzeBuildings 用 poi.lng/poi.lat 统一字段', /poi\.lng[\s\S]{0,200}poi\.lat/.test(buildBody));
assert('analyzeBuildings 坐标校验', /CoordGuard\.isValidLngLat/.test(buildBody));

// ==================== 用例 10：analyzeRoads / analyzeWater 也已切换 ====================
section('用例 10: analyzeRoads / analyzeWater 已切 POIService（3 个）');

assert('analyzeRoads 走 POIService.searchRoads', /POIService\.searchRoads\(/.test(surroundingJs));
assert('analyzeWater 走 POIService.searchWater', /POIService\.searchWater\(/.test(surroundingJs));
assert('analyzeRoads/Buildings 旧 500m 半径已无', !/analyze(Roads|Buildings)[\s\S]{0,1500}radius=500/.test(surroundingJs));

// ==================== 用例 11：index.html 加载顺序 ====================
section('用例 11: index.html 加载顺序（5 个）');

assert('poi-service.js 已在 index.html 引入', /poi-service\.js\?v=1/.test(indexHtml));
assert('poi-service 在 surrounding-analysis 之前',
  indexHtml.indexOf('poi-service.js') < indexHtml.indexOf('surrounding-analysis.js'));
assert('poi-service 在 app.js 之前',
  indexHtml.indexOf('poi-service.js') < indexHtml.indexOf('app.js'));
assert('poi-service 在 coord-guard 之后（保证窗口对象存在）',
  indexHtml.indexOf('coord-guard.js') < indexHtml.indexOf('poi-service.js'));
assert('surrounding-analysis 版本已升 v=12', /surrounding-analysis\.js\?v=12/.test(indexHtml));

// ==================== 用例 12：CHANGELOG 引用 ====================
section('用例 12: CHANGELOG 已记录（3 个）');

assert('CHANGELOG 含 V6.1 标识', /V6\.1/.test(changelog));
assert('CHANGELOG 含 POIService 关键字', /POIService|poi[- ]service|POI\s*Service/.test(changelog));
assert('CHANGELOG 含 analyzeBuildings 改造记录', /analyzeBuildings|建筑.*POIService|POIService.*建筑/.test(changelog));

// ==================== 总结 ====================
console.log('\n========== 总结 ==========');
console.log('通过: ' + passed);
console.log('失败: ' + failed);
if (failed > 0) {
  console.log('失败用例:');
  failures.forEach(function (f) { console.log('  - ' + f); });
  process.exit(1);
}
console.log('✅ V6.1 POIService 数据服务抽象层测试全部通过 (' + passed + ' 个用例)');
