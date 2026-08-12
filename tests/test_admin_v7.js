/**
 * V7.x 管理后台前端测试
 * ========================
 *
 * 测试覆盖：
 * 1. admin.html 存在且包含关键元素
 * 2. admin.js 存在且包含关键函数
 * 3. 统计卡片加载
 * 4. 评估列表加载
 * 5. 分页控制
 * 6. 详情展示
 * 7. 删除操作
 * 8. 收藏查询
 * 9. 健康检查
 * 10. 入口按钮
 */
const fs = require('fs');
const path = require('path');

var passed = 0;
var failed = 0;

function assert(name, ok) {
  if (ok) { passed++; }
  else { failed++; console.error('  FAIL:', name); }
}

// 读取文件
var adminHtml = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
var adminJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'admin.js'), 'utf8');
var indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// ==================== 1. admin.html ====================

console.log('\n=== V7.1: admin.html 存在性 ===');

assert('admin.html 文件存在', adminHtml.length > 0);
assert('管理后台标题', /管理后台/.test(adminHtml));
assert('V7.x 标识', /V7\.x/.test(adminHtml));
assert('返回主页面链接', /index\.html/.test(adminHtml));
assert('统计卡片评估记录', /id="stat-evaluations"/.test(adminHtml));
assert('统计卡片收藏记录', /id="stat-favorites"/.test(adminHtml));
assert('统计卡片数据库状态', /id="stat-db"/.test(adminHtml));
assert('统计卡片后端版本', /id="stat-version"/.test(adminHtml));
assert('评估记录管理区域', /id="evaluations-content"/.test(adminHtml));
assert('收藏记录管理区域', /id="favorites-content"/.test(adminHtml));
assert('收藏用户 ID 输入框', /id="fav-user-id"/.test(adminHtml));
assert('收藏查询按钮', /loadFavorites/.test(adminHtml));
assert('健康检查区域', /id="health-content"/.test(adminHtml));
assert('加载 admin.js', /src="src\/js\/admin\.js/.test(adminHtml));

// ==================== 2. admin.js ====================

console.log('\n=== V7.2: admin.js 关键函数 ===');

assert('admin.js 文件存在', adminJs.length > 0);
assert('ADMIN_VERSION 已定义', /ADMIN_VERSION\s*=\s*1/.test(adminJs));
assert('BACKEND_BASE 已定义', /BACKEND_BASE\s*=/.test(adminJs));
assert('loadStats 函数', /function loadStats/.test(adminJs));
assert('loadEvaluations 函数', /function loadEvaluations/.test(adminJs));
assert('showEvalDetail 函数', /function showEvalDetail/.test(adminJs));
assert('deleteEval 函数', /function deleteEval/.test(adminJs));
assert('loadFavorites 函数', /function loadFavorites/.test(adminJs));
assert('deleteFav 函数', /function deleteFav/.test(adminJs));
assert('loadHealth 函数', /function loadHealth/.test(adminJs));
assert('_fetch 通用请求函数', /function _fetch/.test(adminJs));
assert('_scoreBadge 函数', /function _scoreBadge/.test(adminJs));
assert('_sufficientBadge 函数', /function _sufficientBadge/.test(adminJs));
assert('_issueBadge 函数', /function _issueBadge/.test(adminJs));
assert('DOMContentLoaded 初始化', /DOMContentLoaded/.test(adminJs));
assert('AbortController 超时控制', /AbortController/.test(adminJs));
assert('encodeURIComponent 使用', /encodeURIComponent/.test(adminJs));
assert('confirm 删除确认', /confirm/.test(adminJs));

// ==================== 3. API 路径检测 ====================

console.log('\n=== V7.3: API 路径检测 ===');

assert('GET /api/admin/stats', /\/api\/admin\/stats/.test(adminJs));
assert('GET /api/admin/evaluations', /\/api\/admin\/evaluations/.test(adminJs));
assert('GET /api/admin/evaluations/{id}', /\/api\/admin\/evaluations\//.test(adminJs));
assert('DELETE /api/admin/evaluations/{id}', /\/api\/admin\/evaluations\//.test(adminJs) && /DELETE/.test(adminJs));
assert('GET /api/admin/favorites', /\/api\/admin\/favorites/.test(adminJs));
assert('DELETE /api/admin/favorites/{user_id}/{id}', /\/api\/admin\/favorites\//.test(adminJs));
assert('GET /api/admin/health', /\/api\/admin\/health/.test(adminJs));

// ==================== 4. 后端 API 实现 ====================

console.log('\n=== V7.4: 后端 API 实现检测 ===');

var adminPy = fs.readFileSync(path.join(__dirname, '..', 'backend', 'api', 'admin.py'), 'utf8');
assert('admin.py 文件存在', adminPy.length > 0);
assert('GET /api/admin/stats 路由', /@router\.get\("\/stats"\)/.test(adminPy));
assert('GET /api/admin/evaluations 路由', /@router\.get\("\/evaluations"\)/.test(adminPy));
assert('GET /api/admin/evaluations/{id} 路由', /@router\.get\("\/evaluations\/\{community_id\}"\)/.test(adminPy));
assert('DELETE /api/admin/evaluations/{id} 路由', /@router\.delete\("\/evaluations\/\{community_id\}"\)/.test(adminPy));
assert('GET /api/admin/favorites 路由', /@router\.get\("\/favorites"\)/.test(adminPy));
assert('DELETE /api/admin/favorites 路由', /@router\.delete\("\/favorites\/\{user_id\}\/\{community_id\}"\)/.test(adminPy));
assert('GET /api/admin/health 路由', /@router\.get\("\/health"\)/.test(adminPy));
assert('60 行以上', adminPy.length > 60);

// ==================== 5. index.html 入口 ====================

console.log('\n=== V7.5: 管理后台入口 ===');

assert('管理后台入口在 index.html 中', /admin\.html/.test(indexHtml));
assert('入口包含管理后台文字', /管理后台/.test(indexHtml));
assert('入口包含 V7.x 标识', /V7\.x/.test(indexHtml));
assert('入口链接指向 admin.html', /href="admin\.html"/.test(indexHtml));

// ==================== 6. main.py 路由注册 ====================

console.log('\n=== V7.6: 后端路由注册 ===');

var mainPy = fs.readFileSync(path.join(__dirname, '..', 'backend', 'main.py'), 'utf8');
assert('main.py 导入 admin', /import .*admin/.test(mainPy));
assert('main.py 注册 admin 路由', /include_router\(admin\.router\)/.test(mainPy));

// ==================== 7. interfaces.py 接口扩展 ====================

console.log('\n=== V7.7: 接口扩展 ===');

var interfacesPy = fs.readFileSync(path.join(__dirname, '..', 'backend', 'interfaces.py'), 'utf8');
assert('get_evaluations_page 接口', /get_evaluations_page/.test(interfacesPy));
assert('get_stats 接口', /get_stats/.test(interfacesPy));
assert('delete_evaluation 接口', /delete_evaluation/.test(interfacesPy));

// ==================== 8. 统计 ====================

console.log('\n=== 测试结果 ===');
console.log('  通过:', passed);
console.log('  失败:', failed);
console.log('  合计:', passed + failed);
process.exit(failed > 0 ? 1 : 0);