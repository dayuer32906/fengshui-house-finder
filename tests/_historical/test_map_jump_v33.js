/**
 * 地图跳转三段式动画测试用例
 * 测试目标：V3.3 flyToLocation 强化版
 *
 * 用例1（正常路径）：三段式 zoom 阶段 12 → 18 都在 flyToLocation 中明确出现
 * 用例2（边界情况）：默认 zoom 参数为 18（楼宇级）
 * 用例3（异常处理）：无效坐标（NaN）应被拦截，不调用 setZoomAndCenter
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

console.log('========== V3.3 三段式动画测试 ==========');

// ========== 用例1：正常路径 ==========
console.log('\n[用例1] 正常路径 — flyToLocation 包含三段式 setZoomAndCenter');
const appJs = fs.readFileSync(APP_JS, 'utf-8');

// 第1段：zoom=12
const hasStage1 = /第\s*1\s*段[\s\S]{0,200}?setZoomAndCenter\s*\(\s*12/.test(appJs);
assert('第1段 setZoomAndCenter(12, ...) 存在', hasStage1);

// 第2段：zoom=16
const hasStage2 = /第\s*2\s*段[\s\S]{0,300}?setZoomAndCenter\s*\(\s*16/.test(appJs);
assert('第2段 setZoomAndCenter(16, ...) 存在', hasStage2);

// 第3段：zoom=18 (默认) 或 zoom 变量
const hasStage3 = /第\s*3\s*段[\s\S]{0,300}?setZoomAndCenter\s*\(\s*zoom/.test(appJs);
assert('第3段 setZoomAndCenter(zoom, ...) 存在', hasStage3);

// 版本号一致
const verMatch = appJs.match(/MY_VERSION\s*=\s*(\d+)/);
const myVer = verMatch ? verMatch[1] : 'none';
const htmlSrc = fs.readFileSync(INDEX_HTML, 'utf-8');
const htmlMatch = htmlSrc.match(/app\.js\?v=(\d+)/);
const htmlVer = htmlMatch ? htmlMatch[1] : 'none';
assert('app.js 版本号 = ' + myVer, myVer === '48', '当前=' + myVer);
assert('index.html 脚本版本 = 48', htmlVer === '48', '当前=' + htmlVer);

// ========== 用例2：边界情况 ==========
console.log('\n[用例2] 边界情况 — 默认 zoom=18（楼宇级），无效坐标拦截');

// 默认 zoom=18
const defaultZoomMatch = appJs.match(/zoom\s*=\s*zoom\s*\|\|\s*(\d+)/);
const defaultZoom = defaultZoomMatch ? defaultZoomMatch[1] : 'none';
assert('默认 zoom=18（楼宇级）', defaultZoom === '18', '当前=' + defaultZoom);

// NaN 拦截
const nanCheck = /isNaN\s*\(\s*lng\s*\)\s*\|\|\s*isNaN\s*\(\s*lat\s*\)/.test(appJs);
assert('NaN 坐标拦截逻辑存在', nanCheck);

// 防御性检查：map.setZoomAndCenter 必须存在
const hasGuard = /typeof\s+map\.setZoomAndCenter\s*!==\s*['"]function['"]/.test(appJs);
assert('setZoomAndCenter 可用性检查', hasGuard);

// ========== 用例3：异常处理 ==========
console.log('\n[用例3] 异常处理 — 防御性回退 + 偏差纠正 + 13 个时点强制 3D');

// 防御性回退：setZoomAndCenter 失败 → setCenter + setZoom
const hasFallback = /setZoomAndCenter[\s\S]{0,400}?catch[\s\S]{0,200}?setCenter/.test(appJs);
assert('setZoomAndCenter 失败回退到 setCenter', hasFallback);

// 偏差纠正：距离 > 50m 强制 setCenter
const hasBiasFix = /distance\s*>\s*50/.test(appJs);
assert('偏差 > 50m 强制 setCenter 纠正', hasBiasFix);

// pitch 智能检测：p === 0 || p < 30
const hasPitchCheck = /p\s*===\s*0\s*\|\|\s*p\s*<\s*30/.test(appJs);
assert('pitch 智能检测（p===0 或 p<30 强制 setPitch）', hasPitchCheck);

// CHANGELOG 记录
const changelog = fs.readFileSync(CHANGELOG, 'utf-8');
const hasV33 = /\[V3\.3\]/.test(changelog);
assert('CHANGELOG.md 包含 V3.3 记录', hasV33);

const hasV33Content = /三段式|12→16→18|12\s*→\s*16\s*→\s*18/.test(changelog);
assert('CHANGELOG V3.3 描述三段式（12→16→18）', hasV33Content);

console.log('\n========== 测试结果 ==========');
results.forEach(r => console.log(r));
console.log('\n通过: ' + pass + ' / ' + (pass + fail));
console.log('失败: ' + fail);

process.exit(fail === 0 ? 0 : 1);
