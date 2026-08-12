/**
 * V2.20 罗盘组件测试
 * 验证罗盘参考"一起看地图"APP：全屏十字辅助线 + 底部工具栏
 *
 * 用例1（正常路径）：罗盘主容器 + 全屏十字覆盖层 + 底部工具栏三个 DOM 元素
 * 用例2（边界情况）：磁偏角计算 + 透明度/天心线/跟随模式开关
 * 用例3（异常处理）：close()/show()/destroy() 生命周期
 */

const fs = require('fs');
const path = require('path');

const COMPASS_JS = path.join(__dirname, '..', 'src', 'js', 'compass.js');
const STYLE_CSS = path.join(__dirname, '..', 'src', 'css', 'style.css');
const INDEX_HTML = path.join(__dirname, '..', 'index.html');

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

console.log('========== V2.20 罗盘组件测试 ==========');

const compassJs = fs.readFileSync(COMPASS_JS, 'utf-8');
const css = fs.readFileSync(STYLE_CSS, 'utf-8');
const html = fs.readFileSync(INDEX_HTML, 'utf-8');

// ========== 用例1：正常路径 ==========
console.log('\n[用例1] 正常路径 — 罗盘 + 十字线 + 工具栏 DOM 元素');

// _createCompass 函数
assert('_createCompass 函数存在', /_createCompass\(\)\s*\{/.test(compassJs));
assert('_createCrosshairOverlay 函数存在', /_createCrosshairOverlay\(\)\s*\{/.test(compassJs));
assert('_createBottomToolbar 函数存在', /_createBottomToolbar\(\)\s*\{/.test(compassJs));

// 全屏十字线（南北+东西）—— 颜色用 setAttribute，类名也是动态赋值
assert('北线（红色 stroke=#ef4444）', /setAttribute\('class',\s*'crosshair-n'\)/.test(compassJs) && /setAttribute\('stroke',\s*'#ef4444'\)/.test(compassJs));
assert('南线（红色）', /setAttribute\('class',\s*'crosshair-s'\)/.test(compassJs));
assert('东线（橙红 #f97316）', /setAttribute\('class',\s*'crosshair-e'\)/.test(compassJs) && /setAttribute\('stroke',\s*'#f97316'\)/.test(compassJs));
assert('西线（橙红）', /setAttribute\('class',\s*'crosshair-w'\)/.test(compassJs));

// N/S/E/W 标签
assert('N 北标签', /N\s*北/.test(compassJs));
assert('S 南标签', /S\s*南/.test(compassJs));
assert('E 东标签', /E\s*东/.test(compassJs));
assert('W 西标签', /W\s*西/.test(compassJs));

// 中心准星
assert('中心准星（外圆 r=10）', /setAttribute\('r',\s*'10'\)/.test(compassJs));

// ========== 用例2：边界情况 ==========
console.log('\n[用例2] 边界情况 — 磁偏角 + 透明度 + 天心线 + 跟随模式');

// 磁偏角计算
assert('_computeDeclination 函数存在', /_computeDeclination\(\)\s*\{/.test(compassJs));
assert('磁偏角公式：-10 + (lng-75)*0.18', /-10\s*\+\s*\(c\.lng\s*-\s*75\)\s*\*\s*0\.18/.test(compassJs));
assert('磁偏角显示"磁偏角 +X.X°"', /磁偏角\s*['"]?\s*\+/.test(compassJs));

// 透明度滑块
assert('opacity-slider 输入框', /opacity-slider/.test(compassJs));
assert('opacity 范围 0.3-1.0', /min="30"\s+max="100"/.test(compassJs));

// 天心线
assert('showTianXin 状态', /showTianXin/.test(compassJs));
assert('tianxin-group DOM 元素', /tianxin-group/.test(compassJs));
assert('天心线青色 stroke=#06b6d4', /#06b6d4/.test(compassJs));

// 跟随模式
assert('isFollowMap 状态', /isFollowMap/.test(compassJs));
assert('跟随模式反向地图旋转 totalRotation = -mapRotation', /totalRotation\s*=\s*this\.isFollowMap\s*\?\s*-mapRotation/.test(compassJs));

// CSS 适配
assert('CSS .compass-bottom-toolbar', /\.compass-bottom-toolbar/.test(css));
assert('CSS .toolbar-btn--active 状态', /\.toolbar-btn--active/.test(css));
assert('CSS .opacity-slider 滑块样式', /\.opacity-slider/.test(css));

// ========== 用例3：异常处理 ==========
console.log('\n[用例3] 异常处理 — 生命周期 close()/show()/destroy()');

assert('close() 方法隐藏罗盘+十字+工具栏', /close\(\)\s*\{[\s\S]{0,200}style\.display\s*=\s*['"]none['"]/.test(compassJs));
assert('show() 方法恢复显示', /show\(\)\s*\{[\s\S]{0,200}style\.display\s*=\s*['"]['"]\s*;?/.test(compassJs));
assert('destroy() 完整清理', /destroy\(\)\s*\{[\s\S]{0,300}initialized\s*=\s*false/.test(compassJs));

// lockToCommunity 容错
// 实际代码: if (community.lng == null || community.lat == null) return;
assert('lockToCommunity 坐标无效早退', /community\.lng\s*==\s*null\s*\|\|\s*community\.lat\s*==\s*null[\s\S]{0,40}return/.test(compassJs));
assert('lockToCommunity lngLatToContainer 失败回退手动计算', /lngLatToContainer[\s\S]{0,300}getBounds\(\)/.test(compassJs));

// 验证版本号
const htmlVerMatch = html.match(/compass\.js\?v=(\d+)/);
const compassVer = htmlVerMatch ? htmlVerMatch[1] : 'none';
assert('index.html 引用 compass.js v>=22', parseInt(compassVer) >= 22, '当前=' + compassVer);

console.log('\n========== 测试结果 ==========');
results.forEach(r => console.log(r));
console.log('\n通过: ' + pass + ' / ' + (pass + fail));
console.log('失败: ' + fail);

process.exit(fail === 0 ? 0 : 1);
