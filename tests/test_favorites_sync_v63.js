/**
 * V6.3 favorites 后端同步测试（2026-08-12）
 *
 * 验证 V6.3 改造：
 *   1. FavoritesManager 暴露 _syncToBackend / _loadFromBackend / refresh
 *   2. _syncToBackend POST 正确路径与 body
 *   3. _syncToBackend DELETE 正确路径
 *   4. _loadFromBackend 容错：失败时回退 localStorage
 *   5. add/remove 内部调用 _syncToBackend
 *   6. index.html 加载 favorites.js?v=2
 *   7. favorites.js 版本号升级到 V2.1
 *   8. _syncEnabled 默认 true
 *   9. _backendBaseUrl 默认 localhost:8766
 *  10. _userId 默认 default
 */

const fs = require('fs');
const path = require('path');

const FAVORITES_JS = path.join(__dirname, '..', 'src', 'js', 'favorites.js');
const INDEX_HTML = path.join(__dirname, '..', 'index.html');

let passed = 0, failed = 0;
const failures = [];

function assert(name, condition) {
  if (condition) { console.log('  ✓ ' + name); passed++; }
  else { console.log('  ✗ ' + name); failed++; failures.push(name); }
}
function section(title) { console.log('\n========== ' + title + ' =========='); }

const favJs = fs.readFileSync(FAVORITES_JS, 'utf8');
const indexHtml = fs.readFileSync(INDEX_HTML, 'utf8');

// ==================== 用例 1：FavoritesManager 新接口 ====================
section('用例 1: FavoritesManager 新接口（5 个）');

assert('FavoritesManager 暴露 _syncToBackend 方法', /async _syncToBackend\(/.test(favJs));
assert('FavoritesManager 暴露 _loadFromBackend 方法', /async _loadFromBackend\(\)/.test(favJs));
assert('FavoritesManager 暴露 refresh()', /async refresh\s*\(/.test(favJs));
assert('FavoritesManager 暴露 _backendBaseUrl', /_backendBaseUrl\s*:/.test(favJs));
assert('FavoritesManager 暴露 _userId', /_userId\s*:/.test(favJs));

// ==================== 用例 2：POST 路径与 body ====================
section('用例 2: _syncToBackend POST 请求（5 个）');

const addBody = (favJs.match(/async _syncToBackend[\s\S]{0,2000}/) || [''])[0];
assert('POST 路径 /api/favorites', /this\._backendBaseUrl \+ '\/api\/favorites'/.test(addBody));
assert('POST Content-Type application/json', /'Content-Type':\s*'application\/json'/.test(addBody));
assert('POST body 含 user_id', /user_id:\s*this\._userId/.test(addBody));
assert('POST body 含 community_id', /community_id:\s*id/.test(addBody));
assert('POST body 含 community_name/address/lng/lat/score', /community_name:[\s\S]{0,300}community_address:[\s\S]{0,300}community_lng:[\s\S]{0,300}community_lat:[\s\S]{0,300}score:/.test(addBody));

// ==================== 用例 3：DELETE 路径 ====================
section('用例 3: _syncToBackend DELETE 请求（4 个）');

assert('DELETE 路径 /api/favorites/{id}', /'\/api\/favorites\/' \+ encodeURIComponent\(id\)/.test(addBody));
assert('DELETE query 携带 user_id', /\?user_id=' \+ encodeURIComponent\(this\._userId\)/.test(addBody));
assert('DELETE method 是 DELETE', /method:\s*'DELETE'/.test(addBody));
assert('DELETE 容忍 404（已删除）', /resp\.status\s*!==\s*404/.test(addBody));

// ==================== 用例 4：_loadFromBackend 容错 ====================
section('用例 4: _loadFromBackend 容错（5 个）');

const loadBody = (favJs.match(/async _loadFromBackend\s*\(\)[\s\S]{0,2000}/) || [''])[0];
assert('GET 路径 /api/favorites?user_id=...', /this\._backendBaseUrl \+ '\/api\/favorites\?user_id='/.test(loadBody));
assert('5s AbortController 超时', /AbortController\(\)[\s\S]{0,200}5000/.test(loadBody));
assert('失败时回退 _load()', /回退 localStorage[\s\S]{0,200}return this\._load\(\)/.test(loadBody));
assert('映射 backend favorites → 内部格式', /body\.favorites[\s\S]{0,500}id:\s*e\.community_id/.test(loadBody));
assert('catch 捕获异常不抛出', /catch \(e\)[\s\S]{0,200}console\.warn/.test(loadBody));

// ==================== 用例 5：add/remove 触发同步 ====================
section('用例 5: add/remove 内部触发同步（3 个）');

const addFunc = (favJs.match(/add\(community\)[\s\S]{0,1000}/) || [''])[0];
const removeFunc = (favJs.match(/remove\(community\)[\s\S]{0,1000}/) || [''])[0];
assert('add() 调用 _syncToBackend("add", ...)', /_syncToBackend\('add',\s*community\)/.test(addFunc));
assert('remove() 调用 _syncToBackend("remove", ...)', /_syncToBackend\('remove',\s*community\)/.test(removeFunc));
assert('sync 失败仅 warn，不抛异常（best-effort）', /后端同步失败[\s\S]{0,300}}/.test(addBody));

// ==================== 用例 6：index.html 加载版本 ====================
section('用例 6: index.html 加载（2 个）');

assert('index.html 加载 favorites.js?v=2', /favorites\.js\?v=2/.test(indexHtml));
assert('cb 缓存破坏已生效', /'&' \+ cb/.test(indexHtml));

// ==================== 用例 7：版本号 ====================
section('用例 7: 版本号（2 个）');

assert('favorites.js 头注释版本 V2.1', /版本：V2\.1/.test(favJs));
assert('favorites.js 含 V6.3 标识', /V6\.3/.test(favJs));

// ==================== 用例 8：默认值 ====================
section('用例 8: 默认配置（3 个）');

assert('_syncEnabled 默认 true', /_syncEnabled:\s*true/.test(favJs));
assert('_backendBaseUrl 默认 localhost:8766', /_backendBaseUrl[\s\S]{0,200}localhost:8766/.test(favJs));
assert('_userId 默认 default', /_userId:\s*'default'/.test(favJs));

console.log('\n========== 总结 ==========');
console.log('通过: ' + passed);
console.log('失败: ' + failed);
if (failed > 0) {
  failures.forEach(function (f) { console.log('  - ' + f); });
  process.exit(1);
}
console.log('✅ V6.3 favorites 后端同步测试全部通过 (' + passed + ' 个用例)');
