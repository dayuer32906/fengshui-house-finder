/**
 * V3.5.1 API Key 配置区可见性测试
 * 验证用户能正常访问 API Key 配置区
 *
 * 用例1（正常路径）：API Key 配置区存在且可展开
 * 用例2（边界情况）：地图加载失败时显示"去配置"按钮
 * 用例3（异常处理）：点击占位按钮能展开 API Key 配置区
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

console.log('========== V3.5.1 API Key 配置区可见性测试 ==========');

const appJs = fs.readFileSync(APP_JS, 'utf-8');
const html = fs.readFileSync(INDEX_HTML, 'utf-8');

// ========== 用例1：正常路径 ==========
console.log('\n[用例1] 正常路径 — API Key 配置区存在且默认折叠');

// API Key section 存在
const hasApiKeySection = /id="api-key-section"/.test(html) && /id="api-key-content"/.test(html);
assert('index.html 包含 api-key-section 和 api-key-content', hasApiKeySection);

// 不再 display:none 在 section 上
const sectionNotHidden = !/id="api-key-section"[^>]*style="display:none"/.test(html);
assert('api-key-section 不再强制隐藏', sectionNotHidden);

// 内容区默认 display:none（可折叠）
const contentHidden = /id="api-key-content"[^>]*style="display:none"/.test(html);
assert('api-key-content 默认折叠', contentHidden);

// 版本号（V3.5.1 修复，V3.5.2+ 升级后本测试保持兼容）
const verMatch = appJs.match(/MY_VERSION\s*=\s*(\d+)/);
const myVer = verMatch ? verMatch[1] : 'none';
const htmlVerMatch = html.match(/app\.js\?v=(\d+)/);
const htmlVer = htmlVerMatch ? htmlVerMatch[1] : 'none';
assert('app.js MY_VERSION >= 51（V3.5.1 引入）', parseInt(myVer) >= 51, '当前=' + myVer);
assert('index.html 脚本 v>=51（V3.5.1 引入）', parseInt(htmlVer) >= 51, '当前=' + htmlVer);

// ========== 用例2：边界情况 ==========
console.log('\n[用例2] 边界情况 — 地图加载失败时显示"去配置"按钮');

// 占位提示按钮存在
const hasPlaceholderBtn = /id="map-placeholder-btn"/.test(html);
assert('map-placeholder-btn 存在', hasPlaceholderBtn);

// updateMapAreaState 处理 no-key/error 状态时展开 API Key 区
const hasExpandApiKey = /_expandApiKeySection\s*\(\s*\)/.test(appJs);
assert('_expandApiKeySection 函数调用存在', hasExpandApiKey);

// _expandApiKeySection 函数定义
const hasExpandDef = /function\s+_expandApiKeySection\s*\(/.test(appJs);
assert('_expandApiKeySection 函数已定义', hasExpandDef);

// ========== 用例3：异常处理 ==========
console.log('\n[用例3] 异常处理 — 按钮点击展开 + 输入框聚焦 + 滚动到配置区');

// 占位按钮 click handler
const hasClickHandler = /map-placeholder-btn['"][\s\S]{0,500}?addEventListener\(['"]click['"]/.test(appJs);
assert('map-placeholder-btn 绑定 click 事件', hasClickHandler);

// 滚动到 API Key section
const hasScrollIntoView = /sectionEl\.scrollIntoView/.test(appJs);
assert('点击按钮滚动到 API Key section', hasScrollIntoView);

// 聚焦输入框
const hasFocus = /inputEl\.focus/.test(appJs);
assert('点击按钮聚焦 API Key 输入框', hasFocus);

// CHANGELOG 记录
const changelog = fs.readFileSync(CHANGELOG, 'utf-8');
const hasV351 = /\[V3\.5\.1\]/.test(changelog);
assert('CHANGELOG.md 包含 V3.5.1 记录', hasV351);

const hasV351Content = /API\s*Key\s*配置区|_expandApiKeySection|去配置/.test(changelog);
assert('CHANGELOG V3.5.1 描述 API Key 配置区可见性修复', hasV351Content);

console.log('\n========== 测试结果 ==========');
results.forEach(r => console.log(r));
console.log('\n通过: ' + pass + ' / ' + (pass + fail));
console.log('失败: ' + fail);

process.exit(fail === 0 ? 0 : 1);
