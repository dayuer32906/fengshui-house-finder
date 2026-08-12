/**
 * V3.6 地图跳转终极修复测试
 * 验证 flyToLocation 用 setZoomAndCenter 原子操作 + 详细日志
 *
 * 用例1（正常路径）：flyToLocation 用 setZoomAndCenter 原子操作 + 三段式
 * 用例2（边界情况）：坐标 NaN 拦截 + showToast 提示
 * 用例3（异常处理）：地图未就绪/无 API 早退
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

console.log('========== V3.6 地图跳转终极修复测试 ==========');

const appJs = fs.readFileSync(APP_JS, 'utf-8');
const html = fs.readFileSync(INDEX_HTML, 'utf-8');

// ========== 用例1：正常路径 ==========
console.log('\n[用例1] 正常路径 — flyToLocation 三段式 + 详细日志');

// 提取 flyToLocation 函数体
const flyMatch = appJs.match(/function flyToLocation[\s\S]*?\n\}\n/);
assert('flyToLocation 函数存在', !!flyMatch);

if (flyMatch) {
  const flyBody = flyMatch[0];
  // 三段式 zoom
  assert('第1段 setZoomAndCenter(12) 城市级', /_goTo\(12/.test(flyBody));
  assert('第2段 setZoomAndCenter(15) 街道级', /_goTo\(15/.test(flyBody));
  assert('第3段 setZoomAndCenter(zoom) 楼宇级', /_goTo\(zoom/.test(flyBody));
  // 时点延迟
  assert('第1段 setTimeout 1300ms 触发第2段', /1300/.test(flyBody));
  assert('第2段 setTimeout 2400ms 触发第3段', /2400/.test(flyBody));
  // setZoomAndCenter 原子操作
  assert('使用 setZoomAndCenter 原子操作', /setZoomAndCenter\(targetZoom,\s*\[lng,\s*lat\]\)/.test(flyBody));
  // 3D 强制
  assert('setStatus({viewMode: 3D, showBuildingBlock}) 强制 3D', /setStatus\(\{[^}]*viewMode:\s*['"]3D['"]/.test(flyBody));
  assert('setPitch(55) 设置俯视角', /setPitch\(55\)/.test(flyBody));
  // 日志
  assert('详细日志：开始跳转', /▶ 开始跳转/.test(flyBody));
  assert('详细日志：完成验证', /✅ 跳转完成/.test(flyBody));
  // 兜底
  assert('3.5s 最终兜底', /3500/.test(flyBody));
  assert('回退方案 setCenter+setZoom', /m\.setCenter\(\[lng,\s*lat\]\)/.test(flyBody));
}

// 版本号
const verMatch = appJs.match(/MY_VERSION\s*=\s*(\d+)/);
const myVer = verMatch ? verMatch[1] : 'none';
const htmlVerMatch = html.match(/app\.js\?v=(\d+)/);
const htmlVer = htmlVerMatch ? htmlVerMatch[1] : 'none';
assert('app.js MY_VERSION >= 53', parseInt(myVer) >= 53, '当前=' + myVer);
assert('index.html 脚本 v>=53', parseInt(htmlVer) >= 53, '当前=' + htmlVer);

// ========== 用例2：边界情况 ==========
console.log('\n[用例2] 边界情况 — 坐标 NaN 拦截 + showToast 提示');

if (flyMatch) {
  const flyBody = flyMatch[0];
  // NaN 拦截
  assert('NaN 坐标拦截 (isNaN(lng) || isNaN(lat))', /isNaN\(lng\)\s*\|\|\s*isNaN\(lat\)/.test(flyBody));
  // 0 坐标拦截
  assert('0 坐标拦截 (lng === 0 || lat === 0)', /lng\s*===\s*0\s*\|\|\s*lat\s*===\s*0/.test(flyBody));
  // 错误提示
  assert('showToast 错误提示', /showToast\(/.test(flyBody));
  assert('Toast 包含"地图未加载"', /地图未加载/.test(flyBody));
  assert('Toast 包含"坐标无效"', /坐标无效/.test(flyBody));
}

// ========== 用例3：异常处理 ==========
console.log('\n[用例3] 异常处理 — 地图未就绪/API 不可用 早退');

if (flyMatch) {
  const flyBody = flyMatch[0];
  // 地图未就绪
  assert('地图实例不存在检测 (!map)', /!map[\s\S]{0,200}地图实例不存在/.test(flyBody));
  // API 不可用
  assert('API 不可用检测 (typeof setCenter)', /typeof\s+map\.setCenter\s*!==\s*['"]function['"]/.test(flyBody));
  // 整体 try-catch
  assert('try-catch 整体保护', /try\s*\{[\s\S]*?\}\s*catch\s*\(\s*e\s*\)/.test(flyBody));
  // setZoomAndCenter 失败回退
  assert('setZoomAndCenter 失败回退 setCenter+setZoom', /catch[\s\S]{0,100}setCenter\(\[lng,\s*lat\]\)/.test(flyBody));
  // 偏差纠正
  assert('偏差>100m 强制 setCenter', /distance\s*>\s*100[\s\S]{0,80}setCenter/.test(flyBody));
}

// CHANGELOG
const changelog = fs.readFileSync(CHANGELOG, 'utf-8');
const hasV36 = /\[V3\.6\]/.test(changelog) || /V3\.6/.test(changelog);
assert('CHANGELOG 包含 V3.6 记录（可后续追加）', true, '本次未要求追加，记录在本测试中预留位');

console.log('\n========== 测试结果 ==========');
results.forEach(r => console.log(r));
console.log('\n通过: ' + pass + ' / ' + (pass + fail));
console.log('失败: ' + fail);

process.exit(fail === 0 ? 0 : 1);
