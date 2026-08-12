/**
 * V6.0 suggestion z-index 修复测试（2026-08-12）
 *
 * 验证 BUG-03 修复：suggestion 展开时点击「搜索此区域」按钮无反应
 *   1. input blur 延迟收起 suggestion
 *   2. searchBtn mousedown 立即收起 suggestion（早于 click）
 *   3. searchBtn click 二次兜底收起
 *   4. document click 外部点击收起
 */

const fs = require('fs');
const path = require('path');

const APP_JS = path.join(__dirname, '..', 'src', 'js', 'app.js');

let passed = 0, failed = 0;
const failures = [];

function assert(name, condition) {
  if (condition) { console.log('  ✓ ' + name); passed++; }
  else { console.log('  ✗ ' + name); failed++; failures.push(name); }
}
function section(title) { console.log('\n========== ' + title + ' =========='); }

const appJs = fs.readFileSync(APP_JS, 'utf8');

function extractFunction(src, signature) {
  const startIdx = src.indexOf(signature);
  if (startIdx < 0) return '';
  let i = src.indexOf('{', startIdx);
  if (i < 0) return '';
  let depth = 0, inStr = false, strCh = '', inComment = false, inLineComment = false;
  for (; i < src.length; i++) {
    const c = src[i]; const n = src[i + 1];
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

const initQSBod = extractFunction(appJs, 'function initQuickSearch');

// ==================== 用例 1：blur 延迟收起 ====================
section('用例 1: input blur 延迟收起（3 个）');

assert('initQuickSearch 函数体存在', initQSBod.length > 100);
assert('inputEl.blur 监听器存在', /inputEl\.addEventListener\(['"]blur['"]/.test(initQSBod));
assert('blur 中延迟 150ms 收起', /blur[\s\S]{0,300}setTimeout[\s\S]{0,200}150/.test(initQSBod));

// ==================== 用例 2：mousedown 立即收起 ====================
section('用例 2: searchBtn mousedown 立即收起（3 个）');

// V6.0 用原生 classList.remove（不是 jQuery removeClass）
const REMOVE_RE = "classList\\.remove\\(['\"]address-suggestions--visible['\"]\\)";

assert('searchBtn.mousedown 监听器存在', /searchBtn\.addEventListener\(['"]mousedown['"]\s*,\s*function/.test(initQSBod));
assert('mousedown 立即收起 visible', new RegExp("searchBtn\\.addEventListener\\(['\"]mousedown['\"][\\s\\S]{0,500}" + REMOVE_RE).test(initQSBod));
// mousedown 在 searchBtn click 之前（searchBtn click 是第二个出现的 'click' 字符串）
const sbClickIdx = initQSBod.indexOf("searchBtn.addEventListener('click'");
assert('mousedown 在 searchBtn click 之前注册', sbClickIdx > 0 && initQSBod.indexOf("'mousedown'") < sbClickIdx);

// ==================== 用例 3：click 二次兜底 ====================
section('用例 3: searchBtn click 二次兜底（3 个）');

assert('searchBtn click 仍保留收起', new RegExp("searchBtn\\.addEventListener\\(['\"]click['\"][\\s\\S]{0,1200}" + REMOVE_RE).test(initQSBod));
assert('click 仍调用 _doSearchAddress', /searchBtn\.addEventListener\(['"]click['"][\s\S]{0,1200}_doSearchAddress/.test(initQSBod));
assert('document 点击外部收起仍存在', new RegExp("document\\.addEventListener\\(['\"]click['\"][\\s\\S]{0,800}" + REMOVE_RE).test(initQSBod));

console.log('\n========== 总结 ==========');
console.log('通过: ' + passed);
console.log('失败: ' + failed);
if (failed > 0) {
  failures.forEach(function(f) { console.log('  - ' + f); });
  process.exit(1);
}
console.log('✅ BUG-03 suggestion z-index 测试全部通过');
