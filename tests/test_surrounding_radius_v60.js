/**
 * V6.0 surrounding-analysis 半径 1000m 测试（2026-08-12，V6.1 同步更新）
 *
 * 验证 BUG-05 修复：周边分析半径 500m 太小查不到 POI
 *   1. 道路搜索 radius 改为 1000
 *   2. 水体搜索 radius 1000（已存在，需确认）
 *   3. 建筑搜索 radius 改为 1000
 *   4. 关键词扩展（道路/公路/大道/街/路/快速路/高架）
 *   5. 建筑关键词扩展（小区/住宅/大厦/楼/商务楼/商务住宅/公寓/花园）
 *   6. version 升级到 V1.1
 *
 * V6.1 更新：radius/关键词 全部下沉到 POIService（src/js/poi-service.js），
 *            surrounding-analysis.js 改为调用 POIService.searchXxx()。
 *            本测试同时校验 POIService 与 surrounding-analysis 两侧。
 */

const fs = require('fs');
const path = require('path');

const SURROUNDING_JS = path.join(__dirname, '..', 'src', 'js', 'surrounding-analysis.js');
const POI_SERVICE_JS = path.join(__dirname, '..', 'src', 'js', 'poi-service.js');

let passed = 0, failed = 0;
const failures = [];

function assert(name, condition) {
  if (condition) { console.log('  ✓ ' + name); passed++; }
  else { console.log('  ✗ ' + name); failed++; failures.push(name); }
}
function section(title) { console.log('\n========== ' + title + ' =========='); }

const surroundingJs = fs.readFileSync(SURROUNDING_JS, 'utf8');
const poiServiceJs = fs.readFileSync(POI_SERVICE_JS, 'utf8');

// ==================== 用例 1：半径 1000m（V6.1 移到 POIService）====================
section('用例 1: 半径 1000m（4 个，校验 POIService 与 surrounding-analysis）');

// POIService 内部 radius 默认 1000（函数体 fallback `radius = radius || 1000`）
assert('POIService.searchRoads 默认 radius=1000', /async function searchRoads\([^)]*\)\s*\{[\s\S]{0,200}radius\s*=\s*radius\s*\|\|\s*1000/.test(poiServiceJs));
assert('POIService.searchWater 默认 radius=1000', /async function searchWater\([^)]*\)\s*\{[\s\S]{0,200}radius\s*=\s*radius\s*\|\|\s*1000/.test(poiServiceJs));
assert('POIService.searchBuildings 默认 radius=1000', /async function searchBuildings\([^)]*\)\s*\{[\s\S]{0,200}radius\s*=\s*radius\s*\|\|\s*1000/.test(poiServiceJs));
// surrounding-analysis 显式传 1000 给 POIService
assert('surrounding-analysis.analyzeRoads 显式传 radius=1000', /POIService\.searchRoads\([^)]*1000/.test(surroundingJs));
assert('surrounding-analysis.analyzeWater 显式传 radius=1000', /POIService\.searchWater\([^)]*1000/.test(surroundingJs));
assert('surrounding-analysis.analyzeBuildings 显式传 radius=1000', /POIService\.searchBuildings\([^)]*1000/.test(surroundingJs));

// ==================== 用例 2：关键词扩展（POIService 侧）====================
section('用例 2: 关键词扩展（6 个，校验 POIService.KEYWORDS）');

assert('道路关键词含「公路」', /roads:\s*\[[^\]]*'公路'/.test(poiServiceJs));
assert('道路关键词含「大道」', /roads:\s*\[[^\]]*'大道'/.test(poiServiceJs));
assert('道路关键词含「快速路」', /roads:\s*\[[^\]]*'快速路'/.test(poiServiceJs));
assert('建筑关键词含「商务楼」', /buildings:\s*\[[^\]]*'商务楼'/.test(poiServiceJs));
assert('建筑关键词含「公寓」', /buildings:\s*[[\s\S]{0,400}'公寓'/.test(poiServiceJs));
assert('建筑关键词含「花园」', /buildings:\s*[[\s\S]{0,400}'花园'/.test(poiServiceJs));

// ==================== 用例 3：版本号 ====================
section('用例 3: 版本注释升级（2 个）');

assert('surrounding-analysis.js 注释 V1.2（V6.1 升级）', /版本：V1\.2/.test(surroundingJs));
assert('surrounding-analysis.js 注释含 V6.0 BUG-05', /V6\.0\s*BUG-05/.test(surroundingJs));
assert('poi-service.js 注释含 V6.1', /V6\.1/.test(poiServiceJs));

console.log('\n========== 总结 ==========');
console.log('通过: ' + passed);
console.log('失败: ' + failed);
if (failed > 0) {
  failures.forEach(function(f) { console.log('  - ' + f); });
  process.exit(1);
}
console.log('✅ BUG-05 半径 1000m + 关键词扩展（V6.1 POIService 侧）测试全部通过');
