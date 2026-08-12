/**
 * V6.0 state.communities 同步测试（2026-08-12）
 *
 * 验证 BUG-04 修复：state.communities 与 DOM 同步过滤
 *   1. 保留 AppState.allCommunities 存原始全集
 *   2. 过滤后写入 AppState.communities
 *   3. _doRenderList 是新拆出的渲染函数
 *   4. countEl 反映过滤后数量
 *   5. 评估完成后再次 render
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

const renderListBody = extractFunction(appJs, 'function renderCommunityList');
const doRenderBody = extractFunction(appJs, 'function _doRenderList');

// ==================== 用例 1：保留 allCommunities ====================
section('用例 1: 保留原始全集 allCommunities（3 个）');

assert('renderCommunityList 存在', renderListBody.length > 100);
assert('写 AppState.allCommunities', /AppState\.allCommunities\s*=\s*communities/.test(renderListBody));
assert('AppState.communities 初始 = communities', /AppState\.communities\s*=\s*communities/.test(renderListBody));

// ==================== 用例 2：过滤后写 state ====================
section('用例 2: 过滤后写 state.communities（3 个）');

assert('_doRenderList 函数存在', doRenderBody.length > 100);
assert('_doRenderList 中 filter 存在', /filtered\s*=\s*communities\.filter/.test(doRenderBody));
assert('过滤后写 AppState.communities', /AppState\.communities\s*=\s*filtered/.test(doRenderBody));

// ==================== 用例 3：countEl 反映过滤 ====================
section('用例 3: countEl 反映过滤后数量（2 个）');

assert('countEl 更新为 filtered.length', /countEl\.textContent\s*=\s*String\(filtered\.length\)/.test(doRenderBody));
assert('不再用未过滤的 communities.length', !/function _doRenderList[\s\S]{0,2000}countEl\.textContent\s*=\s*String\(communities\.length\)/.test(appJs));

// ==================== 用例 4：异步评估后再次 render ====================
section('用例 4: 评估完成后再次 render（2 个）');

assert('autoEvaluateCommunities 后调用 _doRenderList', /autoEvaluateCommunities\(communities\)\.then[\s\S]{0,500}_doRenderList/.test(renderListBody));
assert('allCommunities 仍等于当前 communities 才二次 render', /AppState\.allCommunities\s*===\s*communities/.test(renderListBody));

console.log('\n========== 总结 ==========');
console.log('通过: ' + passed);
console.log('失败: ' + failed);
if (failed > 0) {
  failures.forEach(function(f) { console.log('  - ' + f); });
  process.exit(1);
}
console.log('✅ BUG-04 state 同步测试全部通过');
