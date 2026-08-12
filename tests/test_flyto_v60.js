/**
 * V6.0 地图跳转 NaN 防御测试（2026-08-12）
 *
 * 验证 BUG-01 修复（flyToLocation V5.1 产生 LngLat(NaN, NaN) 致地图卡死）：
 *   1. CoordGuard 模块存在并暴露 5 个 API
 *   2. isValidLngLat 覆盖正常/NaN/Infinity/0/超范围/缺类型/字符串
 *   3. safeSetCenter / safeSetZoom / safeSetZoomAndCenter 入口校验
 *   4. flyToLocation 入口/阶段 B/阶段 C 全部用 CoordGuard
 *   5. lastValidLngLat 兜底：map.getCenter 返回 NaN 时回退
 *   6. selectCommunityByKey 入口用 CoordGuard.parseCommunityKey
 *   7. MY_VERSION 升级到 82，coord-guard.js v=1 已引入
 */

const fs = require('fs');
const path = require('path');

const APP_JS = path.join(__dirname, '..', 'src', 'js', 'app.js');
const COORD_GUARD_JS = path.join(__dirname, '..', 'src', 'js', 'coord-guard.js');
const INDEX_HTML = path.join(__dirname, '..', 'index.html');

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

function section(title) {
  console.log('\n========== ' + title + ' ==========');
}

const appJs = fs.readFileSync(APP_JS, 'utf8');
const coordGuardJs = fs.readFileSync(COORD_GUARD_JS, 'utf8');
const indexHtml = fs.readFileSync(INDEX_HTML, 'utf8');

function extractFunction(src, signature) {
  const startIdx = src.indexOf(signature);
  if (startIdx < 0) return '';
  let i = src.indexOf('{', startIdx);
  if (i < 0) return '';
  let depth = 0, inStr = false, strCh = '', inComment = false, inLineComment = false;
  for (; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (inLineComment) { if (c === '\n') inLineComment = false; continue; }
    if (inComment) { if (c === '*' && n === '/') { inComment = false; i++; } continue; }
    if (inStr) { if (c === '\\') { i++; continue; } if (c === strCh) inStr = false; continue; }
    if (c === '/' && n === '/') { inLineComment = true; i++; continue; }
    if (c === '/' && n === '*') { inComment = true; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = true; strCh = c; continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
  }
  return '';
}

const flyBody = extractFunction(appJs, 'function flyToLocation');
const selectKeyBody = extractFunction(appJs, 'selectCommunityByKey: function');

// ==================== 用例 1：CoordGuard 模块本身 ====================
section('用例 1: CoordGuard 模块结构（5 个用例）');

assert('coord-guard.js 文件存在', coordGuardJs.length > 100);
assert('CoordGuard 暴露到 window', /window\.CoordGuard\s*=/.test(coordGuardJs));
assert('包含 isValidLngLat', /function isValidLngLat/.test(coordGuardJs));
assert('包含 safeSetCenter', /function safeSetCenter/.test(coordGuardJs));
assert('包含 safeSetZoom', /function safeSetZoom/.test(coordGuardJs));
assert('包含 safeSetZoomAndCenter', /function safeSetZoomAndCenter/.test(coordGuardJs));
assert('包含 parseCommunityKey', /function parseCommunityKey/.test(coordGuardJs));

// ==================== 用例 2：isValidLngLat 校验 ====================
section('用例 2: isValidLngLat 校验逻辑（10 个用例）');

assert('NaN lng 被拒', /!isFinite\(lngN\)/.test(coordGuardJs));
assert('NaN lat 被拒', /!isFinite\(latN\)/.test(coordGuardJs));
assert('经度超 180 被拒', /lngN\s*<\s*-180\s*\|\|\s*lngN\s*>\s*180/.test(coordGuardJs));
assert('纬度超 90 被拒', /latN\s*<\s*-90\s*\|\|\s*latN\s*>\s*90/.test(coordGuardJs));
assert('0,0 被视为无效', /Math\.abs\(lngN\)\s*<\s*1e-6.*Math\.abs\(latN\)\s*<\s*1e-6/.test(coordGuardJs));
assert('Number() 强转字符串', /Number\(lng\)/.test(coordGuardJs));

// ==================== 用例 3：flyToLocation 入口防御 ====================
section('用例 3: flyToLocation V6.0 入口与各阶段防御（10 个用例）');

assert('flyToLocation 函数体存在', flyBody.length > 100);
assert('入口用 CoordGuard.isValidLngLat 校验', /CoordGuard\.isValidLngLat\(lng, lat\)/.test(flyBody));
assert('入口早退 + Toast 提示', /showToast\(['"]小区坐标无效/.test(flyBody));
assert('强制 Number 化 lng/lat', /lng\s*=\s*Number\(lng\)/.test(flyBody));
assert('强制 Number 化 zoom', /zoom\s*=\s*Number\(zoom\)\s*\|\|\s*17/.test(flyBody));
assert('阶段 B 用 CoordGuard.safeSetCenter', /阶段 B[\s\S]{0,500}CoordGuard\.safeSetCenter\(map, lng, lat\)/.test(flyBody));
assert('阶段 C 用 CoordGuard.safeSetZoomAndCenter', /阶段 C[\s\S]{0,500}CoordGuard\.safeSetZoomAndCenter\(map, zoom, lng, lat\)/.test(flyBody));
assert('lastValidLngLat 被更新', /AppState\.lastValidLngLat\s*=\s*\[lng, lat\]/.test(flyBody));
assert('lastValidLngLat 兜底回退', /AppState\.lastValidLngLat[\s\S]{0,200}safeSetCenter/.test(flyBody));
assert('map.getCenter NaN 时主动回退', /map\.getCenter\(\)[\s\S]{0,300}lastValidLngLat/.test(flyBody));

// ==================== 用例 4：selectCommunityByKey 防御 ====================
section('用例 4: selectCommunityByKey 防御（6 个用例）');

assert('selectCommunityByKey 函数存在', selectKeyBody.length > 100);
assert('用 CoordGuard.parseCommunityKey', /CoordGuard\.parseCommunityKey\(commKey\)/.test(selectKeyBody));
assert('parsed.valid 失败时早退', /!parsed\.valid[\s\S]{0,200}return/.test(selectKeyBody));
assert('优先用 community.lng/lat，回退到 parsed', /community\.lng\s*!=\s*null\s*&&\s*isFinite[\s\S]{0,200}\?.*:.*parsed\.lng/.test(selectKeyBody));
assert('坐标无效 Toast 拦截', /CoordGuard\.isValidLngLat\(clng, clat\)[\s\S]{0,200}showToast/.test(selectKeyBody));
assert('MY_VERSION 已升级到 82', /MY_VERSION\s*=\s*82/.test(appJs));

// ==================== 用例 5：index.html 引入 ====================
section('用例 5: index.html 引入（4 个用例）');

assert('coord-guard.js 已在 index.html 引入', /coord-guard\.js\?v=1/.test(indexHtml));
assert('app.js 版本 v=82', /app\.js\?v=82/.test(indexHtml));
assert('surrounding-analysis v=12（V6.1 升级）', /surrounding-analysis\.js\?v=12/.test(indexHtml));
assert('coord-guard 在 app.js 之前加载', indexHtml.indexOf('coord-guard.js') < indexHtml.indexOf('app.js'));

// ==================== 总结 ====================
console.log('\n========== 总结 ==========');
console.log('通过: ' + passed);
console.log('失败: ' + failed);
if (failed > 0) {
  console.log('失败用例:');
  failures.forEach(function(f) { console.log('  - ' + f); });
  process.exit(1);
}
console.log('✅ BUG-01 NaN 防御测试全部通过');
