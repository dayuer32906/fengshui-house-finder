/**
 * V5.1 地图跳转终极可靠测试（2026-08-12）
 *
 * 验证 flyToLocation V5.1（修复 V5.0 setZoomAndCenter 在 2D→3D 切换瞬间被吞的问题）：
 *   1. 阶段 A (t=0)    : setStatus(3D) + 100ms 等待（视图重建）
 *   2. 阶段 B (t=150)  : setPitch(55) + setCenter + setZoom(10)  城市级
 *   3. 阶段 C (t=900)  : setZoomAndCenter(zoom, [lng, lat])     直接到楼宇级
 *   4. 最终验证 (t=1600)：偏差校验 + 罗盘定位
 *
 * 用例 1（正常路径）：setStatus(3D) 等待 → setCenter → setZoom(10) → setZoomAndCenter
 * 用例 2（边界情况）：参数校验 + 失败回退 + 最终偏差 < 200/1000/2000 米的 Toast 分级
 * 用例 3（异常处理）：UI 按钮 + version 升级到 80 + default zoom=17 + _flyMaxMoveEnd=6
 */

const fs = require('fs');
const path = require('path');

const APP_JS = path.join(__dirname, '..', 'src', 'js', 'app.js');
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
const indexHtml = fs.readFileSync(INDEX_HTML, 'utf8');

// 提取 flyToLocation 函数体（带大括号配对计数，处理嵌套 function）
function extractFunction(src, signature) {
  const startIdx = src.indexOf(signature);
  if (startIdx < 0) return '';
  // 找到 signature 之后第一个 '{'
  let i = src.indexOf('{', startIdx);
  if (i < 0) return '';
  let depth = 0;
  let inStr = false;
  let strCh = '';
  let inComment = false;
  let inLineComment = false;
  for (; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (inLineComment) {
      if (c === '\n') inLineComment = false;
      continue;
    }
    if (inComment) {
      if (c === '*' && n === '/') { inComment = false; i++; }
      continue;
    }
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === strCh) inStr = false;
      continue;
    }
    if (c === '/' && n === '/') { inLineComment = true; i++; continue; }
    if (c === '/' && n === '*') { inComment = true; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = true; strCh = c; continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
  }
  return '';
}
const flyBody = extractFunction(appJs, 'function flyToLocation');

// ==================== 用例 1：正常路径 - V5.1 关键修复结构 ====================
section('用例 1：正常路径 - V5.1 setStatus 等待 + setCenter+setZoom 拆分');

// 1.1 V5.1 标识
assert('1.1 V5.1 标识（注释或日志）',
  /V5\.1/.test(flyBody));

// 1.2 阶段 A：setStatus({ viewMode: '3D' })
assert('1.2 阶段 A 调用 setStatus({ viewMode: \'3D\', showBuildingBlock: true })',
  /setStatus\(\s*\{\s*viewMode\s*:\s*['"]3D['"]\s*,\s*showBuildingBlock\s*:\s*true\s*\}\s*\)/.test(flyBody));

// 1.3 阶段 A：等待视图重建 100ms
assert('1.3 阶段 A 等待 100ms（视图重建）',
  /setTimeout\(function\s*\(\)\s*\{[\s\S]{0,200}setPitch\(55\)/.test(flyBody));

// 1.4 阶段 B：setCenter + setZoom(10) 城市级
assert('1.4 阶段 B setCenter([lng, lat]) + setZoom(10) 城市级',
  /setCenter\(\s*\[lng\s*,\s*lat\]\s*\)/.test(flyBody) &&
  /setZoom\(10\)/.test(flyBody));

// 1.5 阶段 B 延迟 150ms
assert('1.5 阶段 B 延迟 150ms 启动',
  /\},\s*150\s*\)\s*;/.test(flyBody));

// 1.6 阶段 C：setZoomAndCenter(zoom, [lng, lat])
assert('1.6 阶段 C setZoomAndCenter(zoom, [lng, lat]) 楼宇级',
  /setZoomAndCenter\(\s*zoom\s*,\s*\[lng\s*,\s*lat\]\s*\)/.test(flyBody));

// 1.7 阶段 C 延迟 900ms
assert('1.7 阶段 C 延迟 900ms 启动',
  /\},\s*900\s*\)\s*;/.test(flyBody));

// 1.8 _force3D 函数定义
assert('1.8 _force3D 函数定义（统一强制 3D）',
  /var\s+_force3D\s*=\s*function/.test(flyBody));

// 1.9 _force3D 调用 setPitch(55)
const force3DMatch = flyBody.match(/var\s+_force3D\s*=\s*function[\s\S]*?\n\s\s\};/);
assert('1.9 _force3D 中 setPitch(55) 强制 3D',
  force3DMatch && /setPitch\(\s*55\s*\)/.test(force3DMatch[0]));

// 1.10 最终 1600ms 验证 + 罗盘 lockToCommunity
assert('1.10 最终 1600ms 后调用罗盘 lockToCommunity',
  /},\s*1600\s*\)/.test(flyBody) && /FengShuiCompass\.lockToCommunity/.test(flyBody));

// 1.11 进度 Toast 包含「城市级」
assert('1.11 阶段 B 进度 Toast 包含「城市级」',
  /showToast\([\s\S]{0,200}城市级/.test(flyBody));

// 1.12 进度 Toast 包含「楼宇级」
assert('1.12 阶段 C 进度 Toast 包含「楼宇级」',
  /showToast\([\s\S]{0,200}楼宇级/.test(flyBody));

// 1.13 默认 zoom=17
assert('1.13 默认 zoom=17（楼宇级，看清具体楼）',
  /zoom\s*=\s*zoom\s*\|\|\s*17/.test(flyBody));

// 1.14 不再用 STAGES 数组
assert('1.14 移除 V5.0 的 STAGES 数组（var STAGES = [...]）',
  !/var\s+STAGES\s*=\s*\[/.test(flyBody));

// ==================== 用例 2：边界情况 - 错误处理 + 失败回退 ====================
section('用例 2：边界情况 - 错误处理 + 失败回退');

// 2.1 地图实例不存在早退
assert('2.1 地图实例不存在早退（!map）',
  /!map[\s\S]{0,200}地图实例不存在/.test(flyBody));

// 2.2 坐标 NaN/0 拦截
assert('2.2 坐标 NaN/0 拦截',
  /isNaN\(lng\)\s*\|\|\s*isNaN\(lat\)\s*\|\|\s*lng\s*===\s*0\s*\|\|\s*lat\s*===\s*0/.test(flyBody));

// 2.3 setCenter/setZoom 不可用检测（V5.1 改用 setCenter/setZoom 检测）
assert('2.3 setCenter/setZoom 不可用检测',
  /typeof\s+map\.setCenter\s*!==\s*['"]function['"]\s*\|\|\s*typeof\s+map\.setZoom\s*!==\s*['"]function['"]/.test(flyBody));

// 2.4 阶段 B try-catch 保护 setCenter
assert('2.4 阶段 B try-catch 保护 setCenter',
  /try\s*\{[\s\S]{0,200}setCenter\(\s*\[lng/.test(flyBody) &&
  /setCenter\([\s\S]{0,500}catch\s*\(e\)/.test(flyBody));

// 2.5 阶段 B 失败回退到 setZoomAndCenter
assert('2.5 阶段 B 失败回退到 setZoomAndCenter(10, [lng, lat])',
  /setZoomAndCenter\(\s*10\s*,\s*\[lng\s*,\s*lat\]\s*\)/.test(flyBody));

// 2.6 阶段 C try-catch 保护
assert('2.6 阶段 C try-catch 保护 setZoomAndCenter',
  /try\s*\{[\s\S]{0,200}setZoomAndCenter\(\s*zoom/.test(flyBody) &&
  /setZoomAndCenter\([\s\S]{0,500}catch/.test(flyBody));

// 2.7 阶段 C 失败回退到 setCenter+setZoom
assert('2.7 阶段 C 失败回退到 setCenter+setZoom',
  /catch[\s\S]{0,300}setCenter\(\[lng\s*,\s*lat\]\)/.test(flyBody));

// 2.8 最终验证：偏差<200m 显示 ✅
assert('2.8 最终验证：偏差<200m 显示 ✅',
  /dist\s*>=\s*0\s*&&\s*dist\s*<\s*200[\s\S]{0,200}✅/.test(flyBody));

// 2.9 最终验证：偏差<1000m 显示 ⚠️
assert('2.9 最终验证：偏差<1000m 显示 ⚠️',
  /dist\s*<\s*1000[\s\S]{0,200}⚠️/.test(flyBody));

// 2.10 最终验证：偏差>1000m 显示 ❌
assert('2.10 最终验证：偏差>1000m 显示 ❌',
  /dist\s*>=\s*1000[\s\S]{0,200}❌/.test(flyBody));

// 2.11 moveend 监听器最多 6 次
assert('2.11 moveend 最多 6 次（_flyMaxMoveEnd = 6）',
  /_flyMaxMoveEnd\s*=\s*6/.test(appJs) &&
  /_flyMoveEndCount\s*>=\s*AppState\._flyMaxMoveEnd/.test(flyBody));

// 2.12 最终解绑 moveend
assert('2.12 最终解绑 moveend 监听器',
  /map\.off\(\s*['"]moveend['"]\s*,\s*moveEndHandler\s*\)/.test(flyBody));

// ==================== 用例 3：异常处理 - UI 增强 + 版本同步 ====================
section('用例 3：异常处理 - UI 诊断按钮 + 版本同步');

// 3.1 诊断按钮
assert('3.1 UI 诊断按钮（btn-diagnose）',
  /id=["']btn-diagnose["']/.test(indexHtml));

// 3.2 测试跳转按钮
assert('3.2 UI 测试跳转按钮（btn-test-jump）',
  /id=["']btn-test-jump["']/.test(indexHtml));

// 3.3 initHelpButton 中绑定 btn-diagnose
assert('3.3 initHelpButton 绑定 btn-diagnose click',
  /btn-diagnose[\s\S]{0,300}addEventListener/.test(appJs));

// 3.4 initHelpButton 中绑定 btn-test-jump
assert('3.4 initHelpButton 绑定 btn-test-jump click',
  /btn-test-jump[\s\S]{0,300}addEventListener/.test(appJs));

// 3.5 测试跳转用星海名城坐标 113.915, 22.525
assert('3.5 测试跳转用星海名城坐标 (113.915, 22.525)',
  /113\.915[\s\S]{0,200}22\.525/.test(appJs));

// 3.6 诊断按钮调用 diagnose()
assert('3.6 诊断按钮调用 FengShuiApp.diagnose()',
  /FengShuiApp\.diagnose\(\)/.test(appJs));

// 3.7 index.html 脚本版本 v=80
assert('3.7 index.html 脚本升级到 v=80',
  /app\.js\?v=80/.test(indexHtml));

// 3.8 MY_VERSION 升级到 80
assert('3.8 MY_VERSION 升级到 80',
  /var\s+MY_VERSION\s*=\s*80/.test(appJs));

// 3.9 AppState._flyMoveEndCount 存在
assert('3.9 AppState._flyMoveEndCount 计数器',
  /_flyMoveEndCount\s*:\s*0/.test(appJs));

// 3.10 selectCommunity 调用 flyToLocation(..., 19)
assert('3.10 selectCommunity 调用 flyToLocation(..., 19) 看具体楼栋',
  /selectCommunity[\s\S]{0,800}flyToLocation\([\s\S]{0,100},\s*19\s*\)/.test(appJs));

// 3.11 头部注释标识 V5.1
assert('3.11 app.js 头部注释包含 V5.1',
  /版本：V5\.1/.test(appJs));

// 3.12 flyToLocation 上方注释包含 V5.1（注释在函数定义之前）
assert('3.12 flyToLocation 注释包含 V5.1',
  /V5\.1\s+终极可靠修复[\s\S]{0,1500}function\s+flyToLocation/.test(appJs));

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
