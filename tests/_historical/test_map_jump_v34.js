/**
 * V3.4 地图跳转测试用例
 * 验证 flyToLocation 使用 setCenter+setZoom 分步（不用 setZoomAndCenter）
 *
 * 用例1（正常路径）：三段式 _goTo() 调用 + 12→15→18 跨度
 * 用例2（边界情况）：默认 zoom=18（楼宇级），无效坐标拦截
 * 用例3（异常处理）：每个时点强制 3D + 偏差纠正 + 7+ 个 setTimeout 兜底
 */

const fs = require('fs');
const path = require('path');

const APP_JS = path.join(__dirname, '..', 'src', 'js', 'app.js');
const INDEX_HTML = path.join(__dirname, '..', 'index.html');
const CHANGELOG = path.join(__dirname, '..', 'CHANGELOG.md');

let pass = 0;
let fail = 0;
const results = [];

function assert(name, cond, detail) {
  if (cond) {
    pass++;
    results.push('  ✅ ' + name + (detail ? ' — ' + detail : ''));
  } else {
    fail++;
    results.push('  ❌ ' + name + (detail ? ' — ' + detail : ''));
  }
}

console.log('========== V3.4 地图跳转测试 ==========');

const appJs = fs.readFileSync(APP_JS, 'utf-8');

// ========== 用例1：正常路径 ==========
console.log('\n[用例1] 正常路径 — flyToLocation 包含 setCenter+setZoom 分步');

// 关键：必须用 setCenter + setZoom，不能用 setZoomAndCenter（除防御回退外）
const directSetZoomAndCenter = /map\.setZoomAndCenter\s*\(\s*12/.test(appJs) || /setZoomAndCenter\s*\(\s*15/.test(appJs) || /setZoomAndCenter\s*\(\s*zoom/.test(appJs);
assert('flyToLocation 不再直接使用 setZoomAndCenter(12/15/zoom)', !directSetZoomAndCenter, 'V3.4 已废弃 setZoomAndCenter');

// 验证用 setCenter + setZoom 分步
const hasSetCenter = /m\.setCenter\s*\(\s*\[lng,\s*lat\]\s*\)/.test(appJs);
assert('使用 setCenter([lng, lat]) 分步调用', hasSetCenter);

const hasSetZoom = /m\.setZoom\s*\(\s*targetZoom\s*\)/.test(appJs);
assert('使用 setZoom(targetZoom) 分步调用', hasSetZoom);

// 三段式 zoom: 12, 15, 18
const hasStage1Zoom = /_goTo\s*\(\s*12/.test(appJs);
assert('第1段 _goTo(12, ...) 调用', hasStage1Zoom);

const hasStage2Zoom = /_goTo\s*\(\s*15/.test(appJs);
assert('第2段 _goTo(15, ...) 调用', hasStage2Zoom);

const hasStage3Zoom = /_goTo\s*\(\s*zoom/.test(appJs);
assert('第3段 _goTo(zoom, ...) 调用', hasStage3Zoom);

// 版本号
const verMatch = appJs.match(/MY_VERSION\s*=\s*(\d+)/);
const myVer = verMatch ? verMatch[1] : 'none';
const htmlSrc = fs.readFileSync(INDEX_HTML, 'utf-8');
const htmlMatch = htmlSrc.match(/app\.js\?v=(\d+)/);
const htmlVer = htmlMatch ? htmlMatch[1] : 'none';
assert('app.js MY_VERSION = 49', myVer === '49', '当前=' + myVer);
assert('index.html 脚本 v=49', htmlVer === '49', '当前=' + htmlVer);

// ========== 用例2：边界情况 ==========
console.log('\n[用例2] 边界情况 — 默认 zoom=18（楼宇级），无效坐标拦截');

// 默认 zoom=18
const defaultZoomMatch = appJs.match(/zoom\s*=\s*zoom\s*\|\|\s*(\d+)/);
const defaultZoom = defaultZoomMatch ? defaultZoomMatch[1] : 'none';
assert('默认 zoom=18（楼宇级）', defaultZoom === '18', '当前=' + defaultZoom);

// NaN 拦截
const nanCheck = /isNaN\s*\(\s*lng\s*\)\s*\|\|\s*isNaN\s*\(\s*lat\s*\)/.test(appJs);
assert('NaN 坐标拦截逻辑存在', nanCheck);

// 防御性检查：map.setCenter + setZoom 必须可用
const hasCenterGuard = /typeof\s+map\.setCenter\s*!==\s*['"]function['"]/.test(appJs);
const hasZoomGuard = /typeof\s+map\.setZoom\s*!==\s*['"]function['"]/.test(appJs);
assert('setCenter 可用性检查', hasCenterGuard);
assert('setZoom 可用性检查', hasZoomGuard);

// ========== 用例3：异常处理 ==========
console.log('\n[用例3] 异常处理 — 强制 3D + 偏差纠正 + 多时点兜底');

// _fix3D 函数：同时设 pitch + rotation
const hasFix3D = /setPitch\s*\(\s*55\s*\)/.test(appJs) && /setRotation\s*\(\s*0\s*\)/.test(appJs);
assert('_fix3D() 同时 setPitch(55) + setRotation(0)', hasFix3D);

// _goTo 内部：立即 + 多时点兜底
const hasImmediateFix = /_goTo[\s\S]{0,400}?_fix3D\s*\(\s*\)/.test(appJs);
assert('_goTo 内部立即调用 _fix3D()', hasImmediateFix);

const hasDelays = /delays\.forEach|delays\s*&&[\s\S]{0,300}?setTimeout\s*\(\s*_fix3D/.test(appJs);
assert('_goTo 内部 setTimeout(_fix3D) 多个时点兜底', hasDelays);

// 偏差纠正：distance > 50
const hasBiasFix = /distance\s*>\s*50/.test(appJs);
assert('偏差 > 50m 强制 setCenter 纠正', hasBiasFix);

// pitch 智能检测
const hasPitchCheck = /p\s*<\s*30/.test(appJs);
assert('pitch < 30 强制 setPitch 修复', hasPitchCheck);

// 总 setTimeout 兜底数量
var setTimeoutFix3DCount = (appJs.match(/setTimeout\s*\(\s*_fix3D/g) || []).length;
console.log('  [INFO] setTimeout(_fix3D) 调用次数: ' + setTimeoutFix3DCount);
assert('至少有 7 个 setTimeout(_fix3D) 兜底', setTimeoutFix3DCount >= 7, '实际=' + setTimeoutFix3DCount);

// CHANGELOG 记录
const changelog = fs.readFileSync(CHANGELOG, 'utf-8');
const hasV34 = /\[V3\.4\]/.test(changelog);
assert('CHANGELOG.md 包含 V3.4 记录', hasV34);

const hasV34Content = /setCenter\s*\+\s*setZoom|分步/.test(changelog);
assert('CHANGELOG V3.4 描述 setCenter+setZoom 分步方案', hasV34Content);

console.log('\n========== 测试结果 ==========');
results.forEach(r => console.log(r));
console.log('\n通过: ' + pass + ' / ' + (pass + fail));
console.log('失败: ' + fail);

process.exit(fail === 0 ? 0 : 1);
