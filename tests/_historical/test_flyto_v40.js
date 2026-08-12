/**
 * V4.0 地图跳转终极修复测试（2026-08-12）
 *
 * 验证 flyToLocation V4.0：
 *   1. 用 setZoomAndCenter 原子操作（高德官方推荐）
 *   2. moveend 事件监听强制 3D
 *   3. 多次 setTimeout 兜底
 *   4. 最终 3 秒后 setZoomAndCenter 兜底
 *
 * 用例 1（正常路径）：flyToLocation V4.0 必须用 setZoomAndCenter 原子操作
 * 用例 2（边界情况）：moveend 监听器存在 + 最多处理 8 次 + 强制 setPitch(55)
 * 用例 3（异常处理）：API 异常 / 坐标 NaN 拦截 + 3 秒最终兜底
 */

const fs = require('fs');
const path = require('path');

const APP_JS = path.join(__dirname, '..', 'src', 'js', 'app.js');
const MAP_SEARCH_JS = path.join(__dirname, '..', 'src', 'js', 'map-search.js');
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
const mapSearchJs = fs.readFileSync(MAP_SEARCH_JS, 'utf8');
const indexHtml = fs.readFileSync(INDEX_HTML, 'utf8');

// 提取 flyToLocation 函数体
const flyMatch = appJs.match(/function\s+flyToLocation[\s\S]*?\n\}\n/);
const flyBody = flyMatch ? flyMatch[0] : '';

// ==================== 用例 1：正常路径 - V4.0 必备结构 ====================
section('用例 1：正常路径 - V4.0 必备结构');

// 1.1 用 setZoomAndCenter 原子操作
assert('1.1 用 setZoomAndCenter 原子操作（高德推荐）',
  /map\.setZoomAndCenter\(\s*zoom\s*,\s*\[lng\s*,\s*lat\]\s*\)/.test(flyBody));

// 1.2 V4.0 标识
assert('1.2 V4.0 标识（注释或日志）',
  /V4\.0/.test(flyBody));

// 1.3 移除了三段式
const hasThreeStage = /第\s*[123]\s*段/.test(flyBody);
assert('1.3 移除了三段式动画（不再有"第N段"）', !hasThreeStage);

// 1.4 moveend 事件监听
assert('1.4 moveend 事件监听（map.on moveend）',
  /map\.on\(\s*['"]moveend['"]/.test(flyBody));

// 1.5 moveend 中强制 setPitch(55)
const moveendBlock = flyBody.match(/var\s+moveEndHandler\s*=\s*function[\s\S]*?\n\s*\};/);
assert('1.5 moveendHandler 中强制 setPitch(55)',
  moveendBlock && /setPitch\(\s*55\s*\)/.test(moveendBlock[0]));

// 1.6 moveend 中偏差纠正
assert('1.6 moveend 中偏差纠正（>200m 强制 setZoomAndCenter）',
  moveendBlock && /dist\s*>\s*200/.test(moveendBlock[0]));

// 1.7 moveend 最多处理 8 次
assert('1.7 moveend 最多处理 8 次（_flyMaxMoveEnd = 8）',
  /_flyMaxMoveEnd:\s*8/.test(appJs) && /AppState\._flyMoveEndCount\s*>\s*AppState\._flyMaxMoveEnd/.test(flyBody));

// 1.8 setStatus({viewMode: '3D'}) 强制 3D
assert('1.8 强制 viewMode: 3D',
  /setStatus\(\s*\{\s*viewMode:\s*['"]3D['"]/.test(flyBody));

// 1.9 最终 3 秒后 setZoomAndCenter 兜底
const finalBlock = flyBody.match(/}, 3000\);/);
assert('1.9 3 秒后最终 setZoomAndCenter 兜底',
  finalBlock && /setZoomAndCenter\(\s*zoom\s*,\s*\[lng,\s*lat\]\s*\)/.test(flyBody));

// 1.10 最终验证 center/zoom/pitch/rotation/偏差
assert('1.10 最终验证偏差（米）',
  /跳转完成[\s\S]*?偏差=/.test(flyBody));

// ==================== 用例 2：边界情况 - 清理 V3.7 错误设计 ====================
section('用例 2：边界情况 - 清理 V3.7 错误设计');

// 2.1 移除 isFlying 全局锁
assert('2.1 移除 isFlying 全局锁（不再用 AppState.isFlying 标志）',
  !/AppState\.isFlying\s*=\s*true/.test(flyBody) && !/AppState\.isFlying/.test(flyBody));

// 2.2 移除 _ensureCenter NaN 检查
assert('2.2 移除 _ensureCenter NaN 检查（不是根因）',
  !/_ensureCenter/.test(flyBody));

// 2.3 移除 V3.7 _goTo 函数
assert('2.3 移除 V3.7 _goTo 函数',
  !/var\s+_goTo\s*=/.test(flyBody));

// 2.4 参数校验：lng/lat NaN 或 0
assert('2.4 参数校验：lng/lat NaN 或 0 拦截',
  /isNaN\(lng\)\s*\|\|\s*isNaN\(lat\)\s*\|\|\s*lng\s*===\s*0\s*\|\|\s*lat\s*===\s*0/.test(flyBody));

// 2.5 API 防御性检查
assert('2.5 API 防御性：setZoomAndCenter 不可用检测',
  /typeof\s+map\.setZoomAndCenter\s*!==\s*['"]function['"]/.test(flyBody));

// 2.6 异常回退
assert('2.6 setZoomAndCenter 失败回退到 setCenter+setZoom',
  /catch[\s\S]{0,200}setCenter\(\s*\[lng/.test(flyBody));

// 2.7 try-catch 整体保护
assert('2.7 try-catch 整体保护',
  /try\s*\{[\s\S]*setZoomAndCenter[\s\S]*?\}\s*catch/.test(flyBody));

// 2.8 多个 setTimeout 兜底
assert('2.8 多个 setTimeout 兜底强制 3D（[100, 300, 600, 1000, 1500, 2000]）',
  /\[100,\s*300,\s*600,\s*1000,\s*1500,\s*2000\]/.test(flyBody));

// 2.9 最终解绑 moveend 监听器
assert('2.9 最终解绑 moveend 监听器',
  /map\.off\(\s*['"]moveend['"]\s*,\s*moveEndHandler\s*\)/.test(flyBody));

// 2.10 最终调用罗盘定位
assert('2.10 最终调用罗盘定位（lockToCommunity）',
  /FengShuiCompass\.lockToCommunity/.test(flyBody));

// ==================== 用例 3：异常处理 - _fitMapToMarkers 与全局一致性 ====================
section('用例 3：异常处理 - _fitMapToMarkers 与全局一致性');

// 3.1 _fitMapToMarkers 不再依赖 isFlying
const fitBody = mapSearchJs.match(/_fitMapToMarkers\(\)\s*\{[\s\S]*?\n\s\s\},\n/);
assert('3.1 _fitMapToMarkers 不再检查 isFlying 标志',
  fitBody && !/window\.FengShuiApp\.state\.isFlying/.test(fitBody[0]));

// 3.2 _fitMapToMarkers 简化为直接 setFitView
assert('3.2 _fitMapToMarkers 直接调用 setFitView',
  fitBody && /map\.setFitView/.test(fitBody[0]));

// 3.3 AppState 移除 isFlying
assert('3.3 AppState 移除 isFlying 字段',
  !/isFlying:\s*false/.test(appJs) || !/isFlying/.test(appJs.split('AppState = {')[1].split('};')[0]));

// 3.4 index.html 缓存版本号升级到 60
assert('3.4 index.html 脚本版本升级到 v=60',
  /app\.js\?v=60/.test(indexHtml));

// 3.5 index.html 同步 map-search.js
assert('3.5 index.html 同步 map-search.js 脚本版本',
  /map-search\.js\?v=15/.test(indexHtml));

// 3.6 index.html 同步 compass.js
assert('3.6 index.html 同步 compass.js 脚本版本',
  /compass\.js\?v=24/.test(indexHtml));

// 3.7 MY_VERSION 与 index.html 一致
assert('3.7 MY_VERSION 与 index.html 一致（v=60）',
  /var\s+MY_VERSION\s*=\s*60/.test(appJs) && /app\.js\?v=60/.test(indexHtml));

// 3.8 _flyMoveEndCount 计数器
assert('3.8 _flyMoveEndCount 计数器定义',
  /_flyMoveEndCount\s*:\s*0/.test(appJs));

// 3.9 _flyMaxMoveEnd 最大次数 8
assert('3.9 _flyMaxMoveEnd 最大次数 8',
  /_flyMaxMoveEnd\s*:\s*8/.test(appJs));

// 3.10 跳过后保留 setFitView 异常捕获
assert('3.10 setFitView 失败被 try-catch 捕获（不致命）',
  fitBody && /setFitView[\s\S]{0,200}catch[\s\S]{0,100}console\.warn/.test(fitBody[0]));

// ==================== 总结 ====================
console.log('\n========== 测试总结 ==========');
console.log('通过：' + passed);
console.log('失败：' + failed);
console.log('总计：' + (passed + failed));

if (failed > 0) {
  console.log('\n失败用例：');
  failures.forEach(function(name) { console.log('  ✗ ' + name); });
  process.exit(1);
} else {
  console.log('\n✅ 全部通过！');
  process.exit(0);
}
