/**
 * V6.0 删除占位数据测试（2026-08-12）
 *
 * 验证 BUG-02 修复（autoEvaluateCommunities 使用 nameHash + index%6 硬编码生成
 * 「U型局」「收北气」「评分 78」等假数据，违反规则 0.5）：
 *   1. autoEvaluateCommunities 已改为 async
 *   2. 不再有 nameHash、index%6===2 硬编码
 *   3. 真实调用 SurroundingAnalysis.analyzeCommunity
 *   4. 0 POI 时返回 dataSufficient=false（数据不足）
 *   5. 评估结果有 surrounding 字段
 *   6. renderTags 区分数据不足 vs 数据充分
 *   7. 评分基于真实 POI 数量（不是 hash）
 */

const fs = require('fs');
const path = require('path');

const APP_JS = path.join(__dirname, '..', 'src', 'js', 'app.js');
const SURROUNDING_JS = path.join(__dirname, '..', 'src', 'js', 'surrounding-analysis.js');

let passed = 0, failed = 0;
const failures = [];

function assert(name, condition) {
  if (condition) { console.log('  ✓ ' + name); passed++; }
  else { console.log('  ✗ ' + name); failed++; failures.push(name); }
}
function section(title) { console.log('\n========== ' + title + ' =========='); }

const appJs = fs.readFileSync(APP_JS, 'utf8');
const surroundingJs = fs.readFileSync(SURROUNDING_JS, 'utf8');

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

const autoEvalBody = extractFunction(appJs, 'async function autoEvaluateCommunities');
const renderTagsBody = extractFunction(appJs, 'function renderTags');

// ==================== 用例 1：async + SurroundingAnalysis 真实调用 ====================
section('用例 1: autoEvaluateCommunities 改为 async + 真实调用（8 个）');

assert('autoEvaluateCommunities 改为 async', /async function autoEvaluateCommunities/.test(appJs));
assert('函数体提取成功', autoEvalBody.length > 200);
assert('调用 SurroundingAnalysis.analyzeCommunity', /SurroundingAnalysis\.analyzeCommunity\(community/.test(autoEvalBody));
assert('使用 await 等待结果', /await window\.SurroundingAnalysis\.analyzeCommunity/.test(autoEvalBody));
assert('汇总 POI 数量（roadCount）', /roadCount\s*=/.test(autoEvalBody));
assert('汇总 POI 数量（waterCount）', /waterCount\s*=/.test(autoEvalBody));
assert('汇总 POI 数量（buildCount）', /buildCount\s*=/.test(autoEvalBody));
assert('总计 totalPOI', /totalPOI\s*=\s*roadCount\s*\+\s*waterCount\s*\+\s*buildCount/.test(autoEvalBody));

// ==================== 用例 2：删除硬编码 ====================
section('用例 2: 删除 hash 硬编码（6 个）');

assert('autoEval 函数内不再有 nameHash', !/function autoEvaluateCommunities[\s\S]{0,3000}nameHash/.test(appJs));
assert('autoEval 函数内不再有 index % 6 === 2', !/function autoEvaluateCommunities[\s\S]{0,3000}index\s*%\s*6\s*===\s*2/.test(appJs));
assert('autoEval 函数内不再有 isGuaranteedMatch', !/function autoEvaluateCommunities[\s\S]{0,3000}isGuaranteedMatch/.test(appJs));
assert('autoEval 函数内不再有 zeroGodDirections 轮询', !/function autoEvaluateCommunities[\s\S]{0,3000}zeroGodDirections\[\(index\s*\+\s*1\)/.test(appJs));
assert('autoEval 函数内不再有 layoutTypes 数组', !/function autoEvaluateCommunities[\s\S]{0,3000}const layoutTypes\s*=\s*\[/.test(appJs));
assert('autoEval 函数内不再有 random 分配', !/function autoEvaluateCommunities[\s\S]{0,3000}dirSeed\s*=\s*\(nameHash\s*\+\s*index/.test(appJs));

// ==================== 用例 3：数据不足分支 ====================
section('用例 3: 0 POI → 数据不足（6 个）');

assert('0 POI 走 insufficient 分支', /totalPOI\s*===\s*0/.test(autoEvalBody));
assert('使用 _makeInsufficientEval 构造', /_makeInsufficientEval\(community/.test(autoEvalBody));
assert('标记 dataSufficient=false（全局搜）', /dataSufficient:\s*false/.test(appJs));
assert('记录原因 insufficientReason', /insufficientReason/.test(appJs));
assert('level 为「数据不足」', /level:\s*['"]数据不足['"]/.test(appJs));
assert('cssClass 为 insufficient', /cssClass:\s*['"]insufficient['"]/.test(appJs));

// ==================== 用例 4：数据充分分支 ====================
section('用例 4: 有 POI → 真实评分（6 个）');

assert('有 _calcLayoutFromBuildings', /function _calcLayoutFromBuildings/.test(appJs));
assert('有 _calcZeroPositiveFromWater', /function _calcZeroPositiveFromWater/.test(appJs));
assert('有 _calcSurroundingScore', /function _calcSurroundingScore/.test(appJs));
assert('总分公式 30% + 40% + 30%', /realLayoutScore\s*\*\s*0\.3\s*\+\s*realZeroPosScore\s*\*\s*0\.4\s*\+\s*realSurroundingScore\s*\*\s*0\.3/.test(appJs));
assert('breakdown 字段含布局/零正神/周边', /breakdown:\s*['"]布局\s*['"]?\s*\+\s*realLayoutScore/.test(autoEvalBody));
assert('评估结果含 surrounding 字段', /surrounding:\s*surrounding/.test(autoEvalBody));

// ==================== 用例 5：renderTags 区分 ====================
section('用例 5: renderTags 区分（4 个）');

assert('renderTags 存在', renderTagsBody.length > 100);
assert('dataSufficient=false 显示「数据不足·需现场验证」', /dataSufficient\s*===\s*false[\s\S]{0,200}数据不足·需现场验证/.test(renderTagsBody));
assert('dataSufficient=true 才显示 layoutType', /dataSufficient\s*===\s*false[\s\S]{0,300}else\s*\{[\s\S]{0,200}layoutType/.test(renderTagsBody));
assert('不再无脑显示收北气标签', !/function renderTags[\s\S]{0,1000}tags\.push\('收' \+ evalData\.zeroPositiveCheck\.direction \+ '气'\)/.test(appJs) || /dataSufficient/.test(renderTagsBody));

console.log('\n========== 总结 ==========');
console.log('通过: ' + passed);
console.log('失败: ' + failed);
if (failed > 0) {
  failures.forEach(function(f) { console.log('  - ' + f); });
  process.exit(1);
}
console.log('✅ BUG-02 占位数据删除 + 数据不足徽章测试全部通过');
