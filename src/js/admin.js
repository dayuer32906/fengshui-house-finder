/**
 * 管理后台 JS（V7.x）
 * ======================
 *
 * 功能：
 * - V7.1 系统概览（统计卡片）
 * - V7.2 评估记录管理（分页列表 + 详情 + 删除）
 * - V7.3 收藏记录管理（按用户查询 + 删除）
 * - V7.4 系统健康检查
 */

var ADMIN_VERSION = 1;
var BACKEND_BASE = 'http://localhost:8766';

// ==================== 初始化 ====================

document.addEventListener('DOMContentLoaded', function() {
  loadStats();
  loadEvaluations(1);
  loadHealth();
});

// ==================== 通用工具 ====================

async function _fetch(url, options) {
  try {
    var controller = new AbortController();
    var timeoutId = setTimeout(function() { controller.abort(); }, 5000);
    var resp = await fetch(url, Object.assign({ signal: controller.signal }, options));
    clearTimeout(timeoutId);
    if (!resp.ok) return null;
    return await resp.json();
  } catch (e) {
    console.warn('[Admin] 请求失败:', url, e.message);
    return null;
  }
}

function _scoreBadge(score) {
  if (score >= 80) return '<span class="badge badge-green">强烈推荐</span>';
  if (score >= 65) return '<span class="badge badge-blue">推荐</span>';
  if (score >= 50) return '<span class="badge badge-yellow">一般</span>';
  return '<span class="badge badge-red">不推荐</span>';
}

function _sufficientBadge(v) {
  return v ? '<span class="badge badge-green">充足</span>' : '<span class="badge badge-red">不足</span>';
}

function _issueBadge(v) {
  return v ? '<span class="badge badge-red">有</span>' : '<span class="badge badge-green">无</span>';
}

// ==================== V7.1 系统概览 ====================

async function loadStats() {
  var data = await _fetch(BACKEND_BASE + '/api/admin/stats');
  if (data && data.status === 'ok') {
    document.getElementById('stat-evaluations').textContent = data.data.evaluations_count || 0;
    document.getElementById('stat-favorites').textContent = data.data.favorites_count || 0;
  } else {
    document.getElementById('stat-evaluations').textContent = 'ERR';
    document.getElementById('stat-favorites').textContent = 'ERR';
  }
}

// ==================== V7.2 评估记录管理 ====================

var _evPage = 1;

async function loadEvaluations(page) {
  _evPage = page || 1;
  var container = document.getElementById('evaluations-content');
  container.innerHTML = '<div class="loading">加载中...</div>';

  var data = await _fetch(BACKEND_BASE + '/api/admin/evaluations?page=' + _evPage + '&page_size=20');
  if (!data || data.status !== 'ok') {
    container.innerHTML = '<div class="error-msg">加载评估记录失败，请确认后端服务已启动</div>';
    return;
  }

  var records = data.data.records || [];
  var total = data.data.total || 0;
  var totalPages = Math.max(1, Math.ceil(total / 20));

  if (records.length === 0) {
    container.innerHTML = '<div class="empty-msg">暂无评估记录</div>';
    return;
  }

  var html = '<table><thead><tr>';
  html += '<th>小区 ID</th><th>总分</th><th>布局</th><th>布局分</th><th>零正神分</th><th>周边分</th>';
  html += '<th>数据</th><th>问题</th><th>评估时间</th><th>操作</th>';
  html += '</tr></thead><tbody>';

  records.forEach(function(r) {
    var layoutName = r.layout_name || r.layout_type || '-';
    var time = r.evaluated_at ? r.evaluated_at.substring(0, 19).replace('T', ' ') : '-';
    html += '<tr>';
    html += '<td><strong>' + r.community_id + '</strong></td>';
    html += '<td>' + _scoreBadge(r.total_score) + ' ' + r.total_score + '</td>';
    html += '<td>' + layoutName + '</td>';
    html += '<td>' + (r.layout_score || 0) + '</td>';
    html += '<td>' + (r.zero_positive_score || 0) + '</td>';
    html += '<td>' + (r.surrounding_score || 0) + '</td>';
    html += '<td>' + _sufficientBadge(r.data_sufficient) + '</td>';
    html += '<td>' + _issueBadge(r.has_issue) + '</td>';
    html += '<td style="font-size:11px;color:#888;">' + time + '</td>';
    html += '<td>';
    html += '<button class="btn btn-primary btn-sm" onclick="showEvalDetail(\'' + r.community_id + '\')">详情</button> ';
    html += '<button class="btn btn-danger btn-sm" onclick="deleteEval(\'' + r.community_id + '\')">删除</button>';
    html += '</td></tr>';
  });

  html += '</tbody></table>';

  // 分页
  html += '<div class="pagination">';
  html += '<button onclick="loadEvaluations(1)" ' + (_evPage <= 1 ? 'disabled' : '') + '>首页</button>';
  html += '<button onclick="loadEvaluations(' + (_evPage - 1) + ')" ' + (_evPage <= 1 ? 'disabled' : '') + '>上一页</button>';
  html += '<span class="page-info">第 ' + _evPage + ' / ' + totalPages + ' 页（共 ' + total + ' 条）</span>';
  html += '<button onclick="loadEvaluations(' + (_evPage + 1) + ')" ' + (_evPage >= totalPages ? 'disabled' : '') + '>下一页</button>';
  html += '<button onclick="loadEvaluations(' + totalPages + ')" ' + (_evPage >= totalPages ? 'disabled' : '') + '>末页</button>';
  html += '</div>';

  // 详情区域
  html += '<div id="eval-detail-area"></div>';

  container.innerHTML = html;
}

async function showEvalDetail(communityId) {
  var area = document.getElementById('eval-detail-area');
  area.innerHTML = '<div class="loading">加载详情...</div>';

  var data = await _fetch(BACKEND_BASE + '/api/admin/evaluations/' + encodeURIComponent(communityId));
  if (!data || data.status !== 'ok') {
    area.innerHTML = '<div class="error-msg">加载详情失败</div>';
    return;
  }

  var d = data.data;
  var html = '<div class="detail-section">';
  html += '<h4>📄 评估详情：' + d.community_id + '</h4>';
  html += '<div class="detail-row">';
  html += '<div class="detail-item"><label>综合评分</label><span>' + _scoreBadge(d.total_score) + ' ' + d.total_score + '</span></div>';
  html += '<div class="detail-item"><label>动气局</label><span>' + (d.layout_name || d.layout_type || '-') + '</span></div>';
  html += '<div class="detail-item"><label>布局分</label><span>' + d.layout_score + '</span></div>';
  html += '<div class="detail-item"><label>零正神分</label><span>' + d.zero_positive_score + '</span></div>';
  html += '<div class="detail-item"><label>周边分</label><span>' + d.surrounding_score + '</span></div>';
  html += '</div><div class="detail-row" style="margin-top:8px;">';
  html += '<div class="detail-item"><label>零神方</label><span>' + (d.zero_god_direction || '-') + '</span></div>';
  html += '<div class="detail-item"><label>正神方</label><span>' + (d.positive_god_direction || '-') + '</span></div>';
  html += '<div class="detail-item"><label>数据充分</label><span>' + _sufficientBadge(d.data_sufficient) + '</span></div>';
  html += '<div class="detail-item"><label>存在问题</label><span>' + _issueBadge(d.has_issue) + '</span></div>';
  html += '</div>';
  if (d.issue_details && d.issue_details.length > 0) {
    html += '<div class="detail-row" style="margin-top:8px;"><div class="detail-item"><label>问题详情</label><span style="color:#e74c3c;">' + d.issue_details.join('; ') + '</span></div></div>';
  }
  if (d.bonus_details && d.bonus_details.length > 0) {
    html += '<div class="detail-row"><div class="detail-item"><label>加分项</label><span style="color:#27ae60;">' + d.bonus_details.join('; ') + '</span></div></div>';
  }
  if (d.note) {
    html += '<div class="detail-row"><div class="detail-item"><label>备注</label><span>' + d.note + '</span></div></div>';
  }
  html += '<div class="detail-row"><div class="detail-item"><label>评估时间</label><span>' + (d.evaluated_at || '-') + '</span></div></div>';
  html += '<button class="btn btn-sm" style="margin-top:8px;background:#eee;" onclick="document.getElementById(\'eval-detail-area\').innerHTML=\'\'">关闭详情</button>';
  html += '</div>';
  area.innerHTML = html;
}

async function deleteEval(communityId) {
  if (!confirm('确定删除评估记录「' + communityId + '」？')) return;

  var data = await _fetch(BACKEND_BASE + '/api/admin/evaluations/' + encodeURIComponent(communityId), { method: 'DELETE' });
  if (data && data.status === 'ok') {
    loadEvaluations(_evPage);
    loadStats();
  } else {
    alert('删除失败，记录可能已被删除');
    loadEvaluations(_evPage);
  }
}

// ==================== V7.3 收藏记录管理 ====================

async function loadFavorites() {
  var userId = document.getElementById('fav-user-id').value.trim() || 'default_user';
  var container = document.getElementById('favorites-content');
  container.innerHTML = '<div class="loading">加载中...</div>';

  var data = await _fetch(BACKEND_BASE + '/api/admin/favorites?user_id=' + encodeURIComponent(userId));
  if (!data || data.status !== 'ok') {
    container.innerHTML = '<div class="error-msg">加载收藏记录失败，请确认后端服务已启动</div>';
    return;
  }

  var records = data.data || [];
  if (records.length === 0) {
    container.innerHTML = '<div class="empty-msg">用户「' + userId + '」暂无收藏记录</div>';
    return;
  }

  var html = '<table><thead><tr>';
  html += '<th>小区 ID</th><th>小区名称</th><th>评分</th><th>收藏时间</th><th>操作</th>';
  html += '</tr></thead><tbody>';

  records.forEach(function(r) {
    var time = r.created_at ? r.created_at.substring(0, 19).replace('T', ' ') : '-';
    html += '<tr>';
    html += '<td><strong>' + r.community_id + '</strong></td>';
    html += '<td>' + (r.community_name || '-') + '</td>';
    html += '<td>' + _scoreBadge(r.score) + ' ' + r.score + '</td>';
    html += '<td style="font-size:11px;color:#888;">' + time + '</td>';
    html += '<td><button class="btn btn-danger btn-sm" onclick="deleteFav(\'' + r.user_id + '\',\'' + r.community_id + '\')">删除</button></td>';
    html += '</tr>';
  });

  html += '</tbody></table>';
  container.innerHTML = html;
}

async function deleteFav(userId, communityId) {
  if (!confirm('确定删除收藏记录「' + communityId + '」？')) return;

  var data = await _fetch(BACKEND_BASE + '/api/admin/favorites/' + encodeURIComponent(userId) + '/' + encodeURIComponent(communityId), { method: 'DELETE' });
  if (data && data.status === 'ok') {
    loadFavorites();
    loadStats();
  } else {
    alert('删除失败');
    loadFavorites();
  }
}

// ==================== V7.4 健康检查 ====================

async function loadHealth() {
  var container = document.getElementById('health-content');
  container.innerHTML = '<div class="loading">加载中...</div>';

  var data = await _fetch(BACKEND_BASE + '/api/admin/health');
  if (!data || data.status !== 'ok') {
    container.innerHTML = '<div class="error-msg">健康检查失败，请确认后端服务已启动</div>';
    return;
  }

  var d = data.data;
  var dbOk = d.database && d.database.status === '正常';

  document.getElementById('stat-db').textContent = dbOk ? '正常' : '异常';
  document.getElementById('stat-db').style.color = dbOk ? '#27ae60' : '#e74c3c';
  document.getElementById('stat-version').textContent = d.version || '-';

  var html = '<div class="health-row">';
  html += '<div class="health-item"><div class="status-icon">' + (dbOk ? '✅' : '❌') + '</div>';
  html += '<div class="status-label">数据库</div><div class="status-value" style="color:' + (dbOk ? '#27ae60' : '#e74c3c') + ';">' + (d.database ? d.database.status : '未知') + '</div></div>';
  html += '<div class="health-item"><div class="status-icon">📊</div>';
  html += '<div class="status-label">评估记录数</div><div class="status-value">' + (d.evaluations_count || 0) + '</div></div>';
  html += '<div class="health-item"><div class="status-icon">⭐</div>';
  html += '<div class="status-label">收藏记录数</div><div class="status-value">' + (d.favorites_count || 0) + '</div></div>';
  html += '<div class="health-item"><div class="status-icon">🔧</div>';
  html += '<div class="status-label">后端版本</div><div class="status-value">' + (d.version || '-') + '</div></div>';
  html += '</div>';

  container.innerHTML = html;
}