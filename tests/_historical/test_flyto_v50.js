/**
 * V5.0 地图跳转终极可视化测试（2026-08-12）
 *
 * 验证 flyToLocation V5.0：
 *   1. 3 段可视化动画：10 → 15 → 19，每段 800ms
 *   2. 每段调用 setStatus(3D) + setPitch(55)
 *   3. Toast 进度提示
 *   4. UI 增加「🔧 诊断」和「🎯 测试跳转」按钮
 *   5. 默认 zoom=19（楼宇级）
 *
 * 用例 1（正常路径）：3 段 STAGES 数组 + 每段 setZoomAndCenter + Toast
 * 用例 2（边界情况）：参数校验 + 失败回退 + 最终验证 Toast
 * 用例 3（异常处理）：UI 按钮 + version 升级 + map-search.js 兼容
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

// 提取 flyToLocation 函数体
const flyMatch = appJs.match(/function\s+flyToLocation[\s\S]*?\n\}\n/);
const flyBody = flyMatch ? flyMatch[0] : '';

// ==================== 用例 1：正常路径 - V5.0 必备结构 ====================
section('用例 1：正常路径 - V5.0 3 段可视化动画');

// 1.1 V5.0 标识
assert('1.1 V5.0 标识（注释或日志）',
  /V5\.0/.test(flyBody));

// 1.2 STAGES 数组定义
assert('1.2 STAGES 数组定义（包含 3 段动画配置）',
  /var\s+STAGES\s*=\s*\[/.test(flyBody));

// 1.3 STAGES 包含 3 个阶段 (10/15/zoom)
const stagesMatch = flyBody.match(/var\s+STAGES\s*=\s*\[([\s\S]*?)\];/);
let hasThreeStages = false;
if (stagesMatch) {
  const stagesBody = stagesMatch[1];
  hasThreeStages = /zoom:\s*10/.test(stagesBody) &&
                   /zoom:\s*15/.test(stagesBody) &&
                   /zoom:\s*zoom/.test(stagesBody);
}
assert('1.3 STAGES 包含 zoom=10/15/zoom 三段', hasThreeStages);

// 1.4 每个 stage 都有 delay 800ms
assert('1.4 段间间隔 800ms（delay: 800）',
  /delay:\s*800/.test(flyBody));

// 1.5 每段调用 setZoomAndCenter
const stageCount = (flyBody.match(/setZoomAndCenter\(/g) || []).length;
assert('1.5 多次调用 setZoomAndCenter（>=3 次）', stageCount >= 3, '实际=' + stageCount);

// 1.6 每段调用 showToast
assert('1.6 每段 showToast 进度提示',
  /showToast\([\s\S]{0,200}第\s*[123]\s*段/.test(flyBody) ||
  /showToast\([\s\S]{0,200}城市轮廓/.test(flyBody) ||
  /showToast\([\s\S]{0,200}区域定位/.test(flyBody) ||
  /showToast\([\s\S]{0,200}具体楼栋/.test(flyBody));

// 1.7 _force3D 函数定义
assert('1.7 _force3D 函数定义（统一强制 3D）',
  /var\s+_force3D\s*=\s*function/.test(flyBody));

// 1.8 _force3D 中调用 setPitch(55)
const force3DMatch = flyBody.match(/var\s+_force3D\s*=\s*function[\s\S]*?\n\s\s\}/);
assert('1.8 _force3D 中 setPitch(55) 强制 3D',
  force3DMatch && /setPitch\(\s*55\s*\)/.test(force3DMatch[0]));

// 1.9 默认 zoom=19（楼宇级）
assert('1.9 默认 zoom=19（楼宇级，看清具体楼）',
  /zoom\s*=\s*zoom\s*\|\|\s*19/.test(flyBody));

// 1.10 最终 2400ms 后调用 lockToCommunity
assert('1.10 最终 2400ms 后调用罗盘 lockToCommunity',
  /},\s*2400\s*\)/.test(flyBody) && /FengShuiCompass\.lockToCommunity/.test(flyBody));

// ==================== 用例 2：边界情况 - 错误处理 ====================
section('用例 2：边界情况 - 错误处理 + 失败回退');

// 2.1 地图实例不存在早退
assert('2.1 地图实例不存在早退（!map）',
  /!map[\s\S]{0,200}地图实例不存在/.test(flyBody));

// 2.2 坐标 NaN/0 拦截
assert('2.2 坐标 NaN/0 拦截',
  /isNaN\(lng\)\s*\|\|\s*isNaN\(lat\)\s*\|\|\s*lng\s*===\s*0\s*\|\|\s*lat\s*===\s*0/.test(flyBody));

// 2.3 API 不可用检测
assert('2.3 setZoomAndCenter 不可用检测',
  /typeof\s+map\.setZoomAndCenter\s*!==\s*['"]function['"]/.test(flyBody));

// 2.4 try-catch 保护 setZoomAndCenter
assert('2.4 try-catch 保护 setZoomAndCenter',
  /try\s*\{[\s\S]{0,200}setZoomAndCenter[\s\S]{0,200}catch/.test(flyBody));

// 2.5 setZoomAndCenter 失败回退到 setCenter+setZoom
assert('2.5 setZoomAndCenter 失败回退到 setCenter+setZoom',
  /catch[\s\S]{0,200}setCenter\(\s*\[lng/.test(flyBody));

// 2.6 偏差>500m 强制 setZoomAndCenter
assert('2.6 _verify 中偏差>500m 强制 setZoomAndCenter',
  /dist\s*>\s*500[\s\S]{0,200}setZoomAndCenter/.test(flyBody));

// 2.7 最终验证成功/警告 Toast
assert('2.7 最终验证：偏差<200m 显示 ✅',
  /dist\s*<\s*200[\s\S]{0,200}✅/.test(flyBody));

// 2.8 最终验证：偏差>1000m 显示 ❌
assert('2.8 最终验证：偏差>1000m 显示 ❌',
  /dist\s*<\s*1000[\s\S]{0,200}❌/.test(flyBody) ||
  /dist\s*>=\s*1000[\s\S]{0,200}❌/.test(flyBody));

// 2.9 moveend 监听器最多 8 次
assert('2.9 moveend 最多 8 次（_flyMaxMoveEnd = 8）',
  /_flyMaxMoveEnd:\s*8/.test(appJs) && /_flyMoveEndCount\s*>\s*AppState\._flyMaxMoveEnd/.test(flyBody));

// 2.10 最终解绑 moveend
assert('2.10 最终解绑 moveend 监听器',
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

// 3.7 index.html 脚本版本 v=70
assert('3.7 index.html 脚本升级到 v=70',
  /app\.js\?v=70/.test(indexHtml));

// 3.8 MY_VERSION 升级到 70
assert('3.8 MY_VERSION 升级到 70',
  /var\s+MY_VERSION\s*=\s*70/.test(appJs));

// 3.9 AppState._flyMoveEndCount 存在
assert('3.9 AppState._flyMoveEndCount 计数器',
  /_flyMoveEndCount\s*:\s*0/.test(appJs));

// 3.10 移除 isFlying
assert('3.10 AppState 移除 isFlying 字段',
  !/isFlying\s*:/.test(appJs));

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
