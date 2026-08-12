/**
 * 风水找房 - 主应用逻辑
 * 负责：应用初始化、全局状态管理、地图 Key 管理、事件总线、模块协调
 * 版本：V6.4 - 风水评估器后端化
 *   - V6.4: autoEvaluateCommunities 优先调用后端 /api/evaluate API
 *   - V6.4: EvaluationUI.evaluate() 优先调用后端评估
 *   - V6.4: 后端不可用时透明降级到前端 FengShuiEngine
 *   - 继承 V6.0-V6.3 全部修复（BUG-01~05、POI 服务、FastAPI、SQLite）
 */

// ==================== 核清理：在一切代码执行前清除旧版本残留 ====================
(function() {
  // 清理旧版本遗留的 AutoComplete 建议列表
  var oldSuggestions = document.getElementById('address-suggestions');
  if (oldSuggestions) {
    oldSuggestions.innerHTML = '';
    oldSuggestions.classList.remove('address-suggestions--visible');
  }
  // 清理旧版 toast 消息
  var oldToasts = document.querySelectorAll('.app-toast');
  for (var t = 0; t < oldToasts.length; t++) {
    oldToasts[t].remove();
  }
})();

// ==================== 版本守卫：数字比较，确保只运行最高版本 ====================
(function() {
  var MY_VERSION = 82;
  var currentVersion = window._FengShuiAppVersionNum || 0;

  if (currentVersion >= MY_VERSION) {
    // 已有相同或更高版本运行，静默退出
    console.warn('[App] 版本 v' + currentVersion + ' 已运行，跳过 v' + MY_VERSION);
    throw new Error('SKIP_VERSION_' + MY_VERSION);
  }

  // 我们是更高版本，覆盖版本标记（同时抹掉旧版本号，防止后续旧版本绕过守卫）
  window._FengShuiAppVersionNum = MY_VERSION;
  window._FengShuiAppVersion = 'v' + MY_VERSION;
  window._FengShuiAppVersionGuard = 'v' + MY_VERSION;
  window._FengShuiAppInitDone = false;

  console.log('[App] 版本 v' + MY_VERSION + ' 已就位，旧版本将被阻止');
})();

// ==================== 全局状态管理 ====================

// 默认高德地图 API Key（请替换为你自己的 JS API Key，Web服务Key不可用）
const DEFAULT_API_KEY = '48b24d29aae5e3a097296f8ebfbf1f68';

const AppState = {
  // 高德地图 API Key
  apiKey: '',

  // 地图实例
  map: null,

  // 鼠标绘制工具
  mouseTool: null,

  // 当前选中的多边形
  selectedPolygon: null,

  // 小区列表
  communities: [],

  // 当前选中的小区
  selectedCommunity: null,

  // 评估结果缓存 { communityId: evaluationResult }
  evaluations: {},

  // 快速定位搜索状态
  searchCenter: null,    // [lng, lat] 当前搜索中心点
  searchRadius: 3,       // 搜索半径（公里）
  searchCircle: null,    // 地图上的搜索圆
  autoComplete: null,    // 地址自动补全实例

  // 操作历史
  history: [],

  // V5.1 飞行计数器：flyToLocation 进行中的 moveend 处理次数
  _flyMoveEndCount: 0,
  _flyMaxMoveEnd: 6,

  // V6.0 BUG-01 兜底：最后一次有效坐标（用于 setCenter/setZoom 全部失败时回退）
  lastValidLngLat: null,

  // V6.4：后端评估服务地址（风水评估器后端化）
  backendBaseUrl: (typeof window !== 'undefined' && window.FengShuiApp && window.FengShuiApp.state && window.FengShuiApp.state.backendBaseUrl)
    || 'http://localhost:8766'
};

// ==================== 事件总线（发布订阅模式） ====================
const EventBus = {
  _events: {},

  /**
   * 订阅事件
   * @param {string} event - 事件名
   * @param {Function} callback - 回调函数
   */
  on(event, callback) {
    if (!this._events[event]) {
      this._events[event] = [];
    }
    this._events[event].push(callback);
    return () => this.off(event, callback); // 返回取消订阅函数
  },

  /**
   * 取消订阅
   * @param {string} event - 事件名
   * @param {Function} callback - 回调函数
   */
  off(event, callback) {
    if (!this._events[event]) return;
    this._events[event] = this._events[event].filter(cb => cb !== callback);
  },

  /**
   * 发布事件
   * @param {string} event - 事件名
   * @param {*} data - 事件数据
   */
  emit(event, data) {
    if (!this._events[event]) return;
    this._events[event].forEach(callback => {
      try {
        callback(data);
      } catch (err) {
        console.error(`[EventBus] 事件 "${event}" 回调出错:`, err);
      }
    });
  },

  /**
   * 清除所有事件订阅
   */
  clear() {
    this._events = {};
  }
};

// ==================== 工具函数 ====================

/**
 * 从 localStorage 安全读取
 * @param {string} key
 * @param {*} defaultValue
 * @returns {*}
 */
function storageGet(key, defaultValue = null) {
  try {
    const val = localStorage.getItem('fengshui_' + key);
    return val !== null ? val : defaultValue;
  } catch (e) {
    console.warn('[Storage] 读取失败:', e);
    return defaultValue;
  }
}

/**
 * 安全写入 localStorage
 * @param {string} key
 * @param {*} value
 */
function storageSet(key, value) {
  try {
    localStorage.setItem('fengshui_' + key, value);
  } catch (e) {
    console.warn('[Storage] 写入失败:', e);
  }
}

/**
 * 更新顶部状态指示
 * @param {string} status - 'connected' | 'disconnected' | 'loading'
 * @param {string} text - 显示文字
 */
function updateHeaderStatus(status, text) {
  const el = document.getElementById('header-status');
  if (!el) return;
  el.className = 'header-status status-' + status;
  el.textContent = text;
}

/**
 * 更新底部状态栏
 * @param {Object} info - { coords, zoom, engine }
 */
function updateFooter(info) {
  if (info.coords !== undefined) {
    const el = document.getElementById('footer-coords');
    if (el) el.textContent = '坐标: ' + info.coords;
  }
  if (info.zoom !== undefined) {
    const el = document.getElementById('footer-zoom');
    if (el) el.textContent = '缩放: ' + info.zoom;
  }
  if (info.engine !== undefined) {
    const el = document.getElementById('footer-engine');
    if (el) el.textContent = '引擎: ' + info.engine;
  }
}

/**
 * 显示 Toast 通知
 * @param {string} message - 提示文字
 * @param {string} type - 'info' | 'success' | 'error' | 'warning'
 * @param {number} duration - 显示时长（毫秒），默认 4000
 */
function showToast(message, type, duration) {
  type = type || 'info';
  duration = duration || 4000;
  // 移除已有 toast
  var existing = document.querySelector('.app-toast');
  if (existing) existing.remove();
  var toast = document.createElement('div');
  toast.className = 'app-toast app-toast--' + type;
  toast.textContent = message;
  toast.style.cssText = [
    'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:10001;',
    'padding:12px 28px;border-radius:10px;font-size:14px;font-weight:500;',
    'box-shadow:0 6px 20px rgba(0,0,0,0.18);',
    'animation:app-toast-in 0.35s ease;',
    'max-width:90vw;text-align:center;line-height:1.5;',
    'pointer-events:auto;'
  ].join('');
  var colors = {
    info:    { bg: '#1f2937', color: '#fff' },
    success: { bg: '#16a34a', color: '#fff' },
    error:   { bg: '#dc2626', color: '#fff' },
    warning: { bg: '#f59e0b', color: '#1f2937' }
  };
  var c = colors[type] || colors.info;
  toast.style.background = c.bg;
  toast.style.color = c.color;
  document.body.appendChild(toast);
  setTimeout(function() {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s ease';
    setTimeout(function() { if (toast.parentNode) toast.remove(); }, 300);
  }, duration);
}

// 注入 Toast 动画（仅一次）
(function _injectToastKeyframes() {
  if (document.getElementById('app-toast-keyframes')) return;
  var style = document.createElement('style');
  style.id = 'app-toast-keyframes';
  style.textContent = '@keyframes app-toast-in{from{opacity:0;transform:translateX(-50%) translateY(16px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}';
  document.head.appendChild(style);
})();

/**
 * 更新地图区域状态
 * @param {string} state - 'loading' | 'ready' | 'no-key' | 'error'
 */
function updateMapAreaState(state) {
  const loadingEl = document.getElementById('map-loading');
  const placeholderEl = document.getElementById('map-placeholder');
  const placeholderBtn = document.getElementById('map-placeholder-btn');

  // 隐藏所有状态
  if (loadingEl) loadingEl.classList.add('map-loading--hidden');
  if (placeholderEl) placeholderEl.classList.add('hidden');
  if (placeholderBtn) placeholderBtn.style.display = 'none';

  switch (state) {
    case 'loading':
      if (loadingEl) loadingEl.classList.remove('map-loading--hidden');
      break;
    case 'ready':
      // 地图已加载，隐藏所有遮罩
      break;
    case 'no-key':
      if (placeholderEl) {
        placeholderEl.classList.remove('hidden');
        const h3 = placeholderEl.querySelector('h3');
        if (h3) h3.textContent = '需要配置 API Key';
        const p = placeholderEl.querySelector('p');
        if (p) p.textContent = '请在左侧「API Key 配置」区输入您的高德地图 JS API Key，然后点击「保存」按钮加载地图。';
        if (placeholderBtn) placeholderBtn.style.display = '';
      }
      // 自动展开 API Key 配置区
      _expandApiKeySection();
      break;
    case 'error':
      if (placeholderEl) {
        placeholderEl.classList.remove('hidden');
        const h3 = placeholderEl.querySelector('h3');
        if (h3) h3.textContent = '地图加载失败';
        const p = placeholderEl.querySelector('p');
        if (p) p.textContent = 'API Key 验证失败，请检查 Key 是否正确（需使用 Web 端 JS API Key）。点击下方按钮配置新的 Key。';
        if (placeholderBtn) placeholderBtn.style.display = '';
      }
      // 自动展开 API Key 配置区
      _expandApiKeySection();
      break;
  }
}

/**
 * 自动展开 API Key 配置区
 */
function _expandApiKeySection() {
  try {
    var contentEl = document.getElementById('api-key-content');
    var sectionEl = document.getElementById('api-key-section');
    if (contentEl && sectionEl) {
      contentEl.style.display = '';
      var iconEl = sectionEl.querySelector('.collapse-icon');
      if (iconEl) iconEl.classList.remove('collapsed');
    }
    // 显示一个明显的提示
    showToast('需要配置高德地图 API Key 才能使用，请在左侧输入', 'warning', 5000);
  } catch(e) {}
}

/**
 * 加载高德地图 API 并初始化地图
 * @param {string} key - API Key
 * @returns {Promise}
 */
async function loadMap(key) {
  if (!key || !key.trim()) {
    throw new Error('API Key 为空，请输入有效的高德地图 JS API Key');
  }

  updateHeaderStatus('loading', '加载地图中...');
  updateMapAreaState('loading');

  try {
    // 动态加载 API 脚本
    await loadAMapAPI(key);
    AppState.apiKey = key;

    // 初始化地图实例（纯 3D 模式）
    const map = new AMap.Map('map-container', {
      center: [113.95, 22.55], // 默认深圳中心
      zoom: 15,
      viewMode: '3D',
      pitch: 65,
      rotation: 0,
      showBuildingBlock: true,
      buildingAnimation: true,
      features: ['bg', 'road', 'building', 'point'],
      mapStyle: 'amap://styles/light',
      rotateEnable: true,
      resizeEnable: true,
      touchZoom: true,
      dragEnable: true,
      zoomEnable: true,
      doubleClickZoom: true,
      keyboardEnable: true,
      scrollWheel: true
    });

    AppState.map = map;

    // 显式设置 3D 视角（多层保险）
    // 注意：AMap JS API 2.0 没有 setViewMode 方法，调用会抛错并阻止后续 setPitch
    try {
      // 强制开 3D 模式（用 setStatus 控制）
      try {
        map.setStatus({
          viewMode: '3D',
          showBuildingBlock: true
        });
      } catch(e2) { /* 旧版 API 可能没有 viewMode 参数，忽略 */ }
      // 设置 pitch（必须是 0-83 之间）
      map.setPitch(65);
      map.setRotation(0);
      console.log('[App] 地图初始化 3D 视角完成 pitch=' + map.getPitch());
    } catch (e) {
      console.warn('[App] setPitch 失败:', e);
    }

    // 立即强制 3D（多个时点兜底）
    setTimeout(function() { try { map.setPitch(65); map.setRotation(0); } catch(e){} }, 100);
    setTimeout(function() { try { map.setPitch(65); map.setRotation(0); } catch(e){} }, 500);
    setTimeout(function() { try { map.setPitch(65); map.setRotation(0); } catch(e){} }, 1500);

    // 初始化鼠标绘制工具
    AppState.mouseTool = new AMap.MouseTool(map);

    // 隐藏加载遮罩，显示地图
    updateMapAreaState('ready');

    // 绑定地图事件
    bindMapEvents();

    // 更新状态
    updateHeaderStatus('connected', '地图已就绪');
    updateFooter({
      coords: '113.95, 22.55',
      zoom: String(map.getZoom()),
      engine: '已初始化'
    });

    // 初始化罗盘组件
    if (window.FengShuiCompass && window.FengShuiCompass.init) {
      window.FengShuiCompass.init(map);
    }

    // 发布地图就绪事件
    EventBus.emit('map:ready', { map: map });

    console.log('[App] 地图初始化完成');
    return map;

  } catch (err) {
    console.error('[App] 地图加载失败:', err);
    updateMapAreaState('error');
    updateHeaderStatus('disconnected', '地图加载失败');
    throw err;
  }
}

/**
 * 绑定地图事件
 */
function bindMapEvents() {
  const map = AppState.map;
  if (!map) return;

  // 地图移动/缩放时更新底部状态
  map.on('moveend', () => {
    const center = map.getCenter();
    const zoom = map.getZoom();
    updateFooter({
      coords: center.lng.toFixed(2) + ', ' + center.lat.toFixed(2),
      zoom: String(zoom)
    });
    // 强制 3D（防止 moveend 后 pitch 被重置）
    try {
      var p = map.getPitch();
      if (p < 30) {
        map.setPitch(55);
        map.setRotation(0);
      }
    } catch(e) {}
  });

  // 地图缩放变化
  map.on('zoomend', () => {
    const zoom = map.getZoom();
    updateFooter({ zoom: String(zoom) });
    // 强制 3D（防止 zoomend 后 pitch 被重置）
    try {
      var p = map.getPitch();
      if (p < 30) {
        map.setPitch(55);
        map.setRotation(0);
      }
    } catch(e) {}
  });

  // 地图点击（取消选中小区）
  map.on('click', () => {
    EventBus.emit('map:click', {});
  });

  // 发布地图绑定完成事件
  EventBus.emit('map:bound', { map: map });
}

// ==================== API Key 管理 ====================

/**
 * 初始化 API Key 配置区
 */
function initApiKeySection() {
  const savedKey = storageGet('apiKey', '') || DEFAULT_API_KEY;
  const inputEl = document.getElementById('api-key-input');
  const saveBtn = document.getElementById('api-key-save-btn');
  const msgEl = document.getElementById('api-key-msg');
  const sectionEl = document.getElementById('api-key-section');

  if (!inputEl || !saveBtn) return;

  // 如果有 Key，自动填充并折叠配置区
  if (savedKey) {
    inputEl.value = savedKey;
    // 自动折叠配置区
    const contentEl = document.getElementById('api-key-content');
    const iconEl = sectionEl.querySelector('.collapse-icon');
    if (contentEl && iconEl) {
      contentEl.style.display = 'none';
      iconEl.classList.add('collapsed');
    }
  }

  // 保存按钮点击
  saveBtn.addEventListener('click', async () => {
    const key = inputEl.value.trim();
    if (!key) {
      msgEl.textContent = '请输入有效的 API Key';
      msgEl.className = 'msg-text error';
      return;
    }

    msgEl.textContent = '正在验证 Key...';
    msgEl.className = 'msg-text';

    try {
      // 尝试加载地图以验证 Key
      await loadMap(key);
      storageSet('apiKey', key);
      msgEl.textContent = '✓ Key 验证成功，地图已加载';
      msgEl.className = 'msg-text success';

      // 折叠配置区
      const contentEl = document.getElementById('api-key-content');
      const iconEl = sectionEl.querySelector('.collapse-icon');
      if (contentEl && iconEl) {
        contentEl.style.display = 'none';
        iconEl.classList.add('collapsed');
      }

      // 发布 Key 设置成功事件
      EventBus.emit('key:set', { key: key });

    } catch (err) {
      msgEl.textContent = '✗ ' + err.message;
      msgEl.className = 'msg-text error';
    }
  });

  // 回车保存
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      saveBtn.click();
    }
  });
}

// ==================== 折叠面板 ====================

/**
 * 初始化折叠面板
 */
function initCollapsible() {
  document.querySelectorAll('.collapsible').forEach(header => {
    header.addEventListener('click', () => {
      const targetId = header.getAttribute('data-target');
      const content = document.getElementById(targetId);
      const icon = header.querySelector('.collapse-icon');
      if (!content || !icon) return;

      const isHidden = content.style.display === 'none';
      content.style.display = isHidden ? '' : 'none';
      icon.classList.toggle('collapsed', !isHidden);
    });
  });
}

// ==================== 帮助按钮 ====================

/**
 * 初始化帮助按钮
 */
function initHelpButton() {
  const btnHelp = document.getElementById('btn-help');
  if (btnHelp) {
    btnHelp.addEventListener('click', () => {
      document.getElementById('help-section').classList.toggle('hidden');
      document.getElementById('community-section').classList.add('hidden');
    });
  }

  // 诊断按钮：调用 diagnose() 显示当前地图状态
  const btnDiagnose = document.getElementById('btn-diagnose');
  if (btnDiagnose) {
    btnDiagnose.addEventListener('click', () => {
      console.log('========== 🔧 用户点击诊断按钮 ==========');
      if (window.FengShuiApp && window.FengShuiApp.diagnose) {
        window.FengShuiApp.diagnose();
      } else {
        console.error('[诊断] FengShuiApp.diagnose 不可用');
      }
    });
  }

  // 测试跳转按钮：跳到一个固定的演示坐标（星海名城）
  const btnTestJump = document.getElementById('btn-test-jump');
  if (btnTestJump) {
    btnTestJump.addEventListener('click', () => {
      console.log('========== 🎯 用户点击测试跳转按钮 ==========');
      // 星海名城坐标：113.915, 22.525
      var testLng = 113.915;
      var testLat = 22.525;
      console.log('[测试跳转] 目标：星海名城 lng=' + testLng + ' lat=' + testLat);
      if (window.showToast) {
        showToast('🎯 测试跳转到星海名城...', 'info', 1500);
      }
      if (window.FengShuiApp && window.FengShuiApp.diagnose) {
        window.FengShuiApp.diagnose(testLng, testLat);
      } else if (typeof flyToLocation === 'function') {
        flyToLocation(testLng, testLat, 19);
      } else {
        console.error('[测试跳转] flyToLocation 不可用');
      }
    });
  }
}

// ==================== 筛选条件 ====================

/**
 * 初始化筛选条件
 */
function initFilters() {
  const minScoreEl = document.getElementById('filter-min-score');
  const sortEl = document.getElementById('filter-sort');
  const layoutTypeEl = document.getElementById('filter-layout-type');
  const zeroGodEl = document.getElementById('filter-zero-god');

  const triggerFilter = () => {
    EventBus.emit('filter:change', {
      minScore: minScoreEl ? parseInt(minScoreEl.value) || 0 : 0,
      sort: sortEl ? sortEl.value : 'score-desc',
      layoutType: layoutTypeEl ? layoutTypeEl.value : '',
      zeroGod: zeroGodEl ? zeroGodEl.value : ''
    });
  };

  if (minScoreEl) minScoreEl.addEventListener('change', triggerFilter);
  if (sortEl) sortEl.addEventListener('change', triggerFilter);
  if (layoutTypeEl) layoutTypeEl.addEventListener('change', triggerFilter);
  if (zeroGodEl) zeroGodEl.addEventListener('change', triggerFilter);
}

// ==================== 快速定位搜索 ====================

/**
 * 本地地址数据库
 * 合并城市坐标 + 演示数据小区，用于输入建议和快速定位
 */
var LOCAL_ADDRESS_DB = [];

function _buildLocalAddressDB() {
  if (LOCAL_ADDRESS_DB.length > 0) return;
  // 城市坐标
  var cityNames = Object.keys(CITY_COORDS);
  cityNames.forEach(function(name) {
    LOCAL_ADDRESS_DB.push({
      name: name + '市',
      district: '',
      lng: CITY_COORDS[name][0],
      lat: CITY_COORDS[name][1],
      type: 'city'
    });
  });
  // 演示数据小区（同步合并，不依赖 setTimeout）
  _ensureDemoDataMerged();
}

function _ensureDemoDataMerged() {
  if (window._demoDataMerged) return;
  if (window.MapSearch && window.MapSearch._demoCommunities) {
    var demos = window.MapSearch._demoCommunities;
    var seen = {};
    LOCAL_ADDRESS_DB.forEach(function(item) { seen[item.name] = true; });
    demos.forEach(function(c) {
      if (!seen[c.name]) {
        seen[c.name] = true;
        LOCAL_ADDRESS_DB.push({
          name: c.name,
          district: c.address || '',
          lng: c.lng,
          lat: c.lat,
          type: 'community'
        });
      }
    });
    window._demoDataMerged = true;
    console.log('[QuickSearch] 本地地址库已构建，共 ' + LOCAL_ADDRESS_DB.length + ' 条');
  }
}

/**
 * 本地地址匹配
 * @param {string} keyword - 搜索关键词
 * @returns {Array} 匹配结果（最多10条）
 */
function _localMatchAddress(keyword) {
  if (!keyword || keyword.length < 2) return [];
  // 确保演示数据已合并（每次调用时同步检查，不依赖 setTimeout）
  _ensureDemoDataMerged();
  var kw = keyword.toLowerCase().replace(/[省市]/g, '');
  var results = [];
  // 拆分关键词：按空格/逗号拆分
  var parts = kw.split(/[\s,，、]+/).filter(function(p) { return p.length >= 2; });
  // 如果只有一大段中文，按常见地址后缀拆分（"深圳南山区海岸时代公寓"→["深圳","南山区","海岸时代公寓"]）
  if (parts.length <= 1 && kw.length > 4) {
    var smartParts = kw.replace(/([市区县镇])/g, '$1|').split('|').filter(function(p) { return p.length >= 2; });
    if (smartParts.length > 1) { parts = smartParts; }
  }
  for (var i = 0; i < LOCAL_ADDRESS_DB.length; i++) {
    var item = LOCAL_ADDRESS_DB[i];
    var itemName = item.name.toLowerCase();
    var searchText = (item.district + ' ' + item.name).toLowerCase().replace(/[省市]/g, '');
    // 策略1：全关键词匹配
    var matched = searchText.indexOf(kw) >= 0;
    // 策略2：任一分词匹配
    if (!matched) {
      for (var p = 0; p < parts.length; p++) {
        if (searchText.indexOf(parts[p]) >= 0) { matched = true; break; }
      }
    }
    // 策略3：关键词包含小区名（如"深圳南山区海岸时代公寓"包含"海岸时代公寓"）
    if (!matched && itemName.length >= 2 && kw.indexOf(itemName) >= 0) {
      matched = true;
    }
    // 策略4：小区名包含关键词（如"海岸时代"匹配"海岸时代公寓"）
    if (!matched && kw.length >= 2 && itemName.indexOf(kw) >= 0) {
      matched = true;
    }
    if (matched) {
      results.push(item);
      // 不限制结果数量，确保所有匹配项都被收集（DB 仅 58 条，性能无影响）
    }
  }
  return results;
}

/**
 * 初始化快速定位模块
 */
function initQuickSearch() {
  var inputEl = document.getElementById('address-search-input');
  var suggestionsEl = document.getElementById('address-suggestions');
  var radiusSelect = document.getElementById('search-radius-select');
  var searchBtn = document.getElementById('btn-quick-search');
  var statusEl = document.getElementById('quick-search-status');

  if (!inputEl || !searchBtn) return;

  // 构建本地地址库
  _buildLocalAddressDB();

  // 监听半径变化
  if (radiusSelect) {
    radiusSelect.addEventListener('change', function() {
      AppState.searchRadius = parseInt(this.value) || 3;
      if (AppState.searchCenter && AppState.map) {
        drawSearchCircle(AppState.searchCenter, AppState.searchRadius);
      }
    });
    AppState.searchRadius = parseInt(radiusSelect.value) || 3;
  }

  // 输入时本地匹配
  var suggestTimer = null;
  inputEl.addEventListener('input', function() {
    var val = this.value.trim();
    if (!val || val.length < 2) {
      if (suggestionsEl) {
        suggestionsEl.innerHTML = '';
        suggestionsEl.classList.remove('address-suggestions--visible');
      }
      return;
    }
    clearTimeout(suggestTimer);
    suggestTimer = setTimeout(function() {
      _renderLocalSuggestions(val, suggestionsEl, inputEl);
    }, 200);
  });

  // V6.0 BUG-03：输入框 focus 时立即收起 suggestion（让出 z-index 给搜索按钮）
  inputEl.addEventListener('focus', function() {
    // 不收起，等用户输入；只对 blur 做处理
  });

  // V6.0 BUG-03：输入框 blur 时收起 suggestion（用户已离开输入区）
  inputEl.addEventListener('blur', function() {
    // 延迟 150ms 收起，让 suggestion 上的 click 事件先触发
    setTimeout(function() {
      if (suggestionsEl) {
        suggestionsEl.classList.remove('address-suggestions--visible');
      }
    }, 150);
  });

  // 点击输入框外部关闭建议列表
  document.addEventListener('click', function(e) {
    if (suggestionsEl && !inputEl.contains(e.target) && !suggestionsEl.contains(e.target)) {
      suggestionsEl.classList.remove('address-suggestions--visible');
    }
  });

  // 搜索按钮点击
  searchBtn.addEventListener('mousedown', function() {
    // V6.0 BUG-03：mousedown 先于 click 触发，先收起 suggestion 避免按钮被遮挡
    if (suggestionsEl) suggestionsEl.classList.remove('address-suggestions--visible');
  });
  searchBtn.addEventListener('click', function() {
    var addr = inputEl.value.trim();
    if (!addr) {
      showToast('请先输入地址或地名', 'warning', 3000);
      return;
    }
    if (!AppState.map) {
      showToast('地图尚未加载，请先配置 API Key', 'error', 4000);
      return;
    }
    if (suggestionsEl) suggestionsEl.classList.remove('address-suggestions--visible');
    _doSearchAddress(addr, statusEl);
  });

  // 回车搜索
  inputEl.addEventListener('keydown', function(e) {
    if (e.key === 'Enter') {
      if (suggestionsEl) suggestionsEl.classList.remove('address-suggestions--visible');
      searchBtn.click();
    }
  });

  console.log('[QuickSearch] 快速定位模块初始化完成（本地匹配模式）');
}

/**
 * 渲染本地匹配建议列表
 */
function _renderLocalSuggestions(keyword, container, inputEl) {
  if (!container) return;
  var matches = _localMatchAddress(keyword);
  if (matches.length === 0) {
    container.classList.remove('address-suggestions--visible');
    return;
  }
  var html = '';
  matches.forEach(function(item) {
    var typeLabel = item.type === 'city' ? '城市' : '小区';
    html += '<div class="address-suggestion-item"'
      + ' data-lng="' + item.lng + '" data-lat="' + item.lat + '"'
      + ' data-name="' + escapeHtml(item.name) + '"'
      + ' data-district="' + escapeHtml(item.district || '') + '">'
      + '<span class="suggestion-name">' + escapeHtml(item.name) + '</span>'
      + '<span class="suggestion-district">' + escapeHtml(item.district || '') + '</span>'
      + '<span class="suggestion-type">' + typeLabel + '</span>'
      + '</div>';
  });
  container.innerHTML = html;
  container.classList.add('address-suggestions--visible');

  // 绑定点击事件
  var items = container.querySelectorAll('.address-suggestion-item');
  items.forEach(function(item) {
    item.addEventListener('click', function() {
      var lng = parseFloat(this.getAttribute('data-lng'));
      var lat = parseFloat(this.getAttribute('data-lat'));
      var name = this.getAttribute('data-name');
      var district = this.getAttribute('data-district') || '';
      var fullName = district ? (district + ' ' + name) : name;

      inputEl.value = fullName;
      container.classList.remove('address-suggestions--visible');

      if (!isNaN(lng) && !isNaN(lat)) {
        centerMapAndDraw(lng, lat, fullName);
        var statusEl = document.getElementById('quick-search-status');
        if (statusEl) statusEl.textContent = '已定位: ' + name.slice(0, 30);
        var radius = AppState.searchRadius;
        showToast('已定位到「' + name.slice(0, 20) + '」，正在搜索周边 ' + radius + ' 公里内小区...', 'info', 2000);
        setTimeout(function() {
          EventBus.emit('search:radius', { center: [lng, lat], radiusKm: radius });
        }, 600);
      } else {
        showToast('正在查找「' + name.slice(0, 15) + '」...', 'info', 2000);
        _doSearchAddress(fullName, document.getElementById('quick-search-status'));
      }
    });
  });
}

/**
 * 综合搜索地址：PlaceSearch → Geocoder → 城市坐标兜底
 * @param {string} address - 地址文本
 * @param {HTMLElement} statusEl
 */
function _doSearchAddress(address, statusEl) {
  if (statusEl) statusEl.textContent = '正在定位...';
  showToast('正在搜索「' + address.slice(0, 20) + '」...', 'info', 2000);

  if (!window.AMap) {
    showToast('地图组件未加载，请刷新页面后重试', 'error', 5000);
    return;
  }

  // 核心策略：本地匹配优先（API Key 权限不足，直接跳过 PlaceSearch/Geocoder）
  var localMatch = _localMatchAddress(address);
  if (localMatch.length > 0) {
    // 按匹配质量排序：小区优先于城市，名称完全匹配 > 名称包含 > 其他
    localMatch.sort(function(a, b) {
      // 小区优先于城市
      if (a.type !== b.type) {
        if (a.type === 'community') return -1;
        if (b.type === 'community') return 1;
      }
      var aExact = (a.name === address || address.indexOf(a.name) >= 0) ? 1 : 0;
      var bExact = (b.name === address || address.indexOf(b.name) >= 0) ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.name.length - a.name.length;
    });
    var best = localMatch[0];
    if (!isNaN(best.lng) && !isNaN(best.lat)) {
      centerMapAndDraw(best.lng, best.lat, best.name);
      if (statusEl) statusEl.textContent = '已定位: ' + best.name;
      var radius = AppState.searchRadius;
      showToast('已定位到「' + best.name.slice(0, 20) + '」，正在搜索周边 ' + radius + ' 公里内小区...', 'success', 2000);
      setTimeout(function() {
        EventBus.emit('search:radius', { center: [best.lng, best.lat], radiusKm: radius });
      }, 300);
      return;
    }
  }

  // 本地匹配失败，退到城市坐标兜底
  _locateViaCityFallbackV2(address, statusEl);
}

/**
 * PlaceSearch 搜索 V2（简化版）
 */
function _tryPlaceSearchV2(address, city, statusEl) {
  var done = false;
  var tid = setTimeout(function() {
    if (!done) { done = true; _tryGeocodeFallbackV2(address, statusEl); }
  }, 5000);

  try {
    var opts = { pageSize: 5, extensions: 'all', autoFitView: false };
    if (city) opts.city = city.replace(/市$/, '');
    var ps = new AMap.PlaceSearch(opts);

    ps.search(address, function(status, result) {
      if (done) return;
      if (status === 'complete' && result.info === 'OK') {
        var pois = (result.poiList && result.poiList.pois) || [];
        if (pois.length > 0) {
          var best = _pickBestPoi(pois, address);
          if (best && best.location) {
            done = true;
            clearTimeout(tid);
            var lng = best.location.lng, lat = best.location.lat;
            if (lng != null && lat != null && !isNaN(lng) && !isNaN(lat)) {
              centerMapAndDraw(lng, lat, best.name || address);
              if (statusEl) statusEl.textContent = '已定位: ' + (best.name || address).slice(0, 30);
              var radius = AppState.searchRadius;
              showToast('已定位到「' + (best.name || address).slice(0, 20) + '」，正在搜索周边 ' + radius + ' 公里内小区...', 'info', 2000);
              setTimeout(function() {
                EventBus.emit('search:radius', { center: [lng, lat], radiusKm: radius });
              }, 600);
              return;
            }
          }
        }
      }
      if (!done) { done = true; clearTimeout(tid); _tryGeocodeFallbackV2(address, statusEl); }
    });
  } catch (e) {
    if (!done) { done = true; clearTimeout(tid); _tryGeocodeFallbackV2(address, statusEl); }
  }
}

/**
 * Geocoder 兜底 V2
 */
function _tryGeocodeFallbackV2(address, statusEl) {
  if (!window.AMap || !window.AMap.Geocoder) {
    _locateViaCityFallbackV2(address, statusEl);
    return;
  }
  var done = false;
  var tid = setTimeout(function() {
    if (!done) { done = true; _locateViaCityFallbackV2(address, statusEl); }
  }, 3000);

  try {
    var gc = new AMap.Geocoder({ city: '全国' });
    gc.getLocation(address, function(status, result) {
      if (done) return;
      done = true;
      clearTimeout(tid);
      if (status === 'complete' && result.info === 'OK' && result.geocodes && result.geocodes.length > 0) {
        var g = result.geocodes[0];
        var lng = g.location.lng, lat = g.location.lat;
        if (lng != null && lat != null && !isNaN(lng) && !isNaN(lat)) {
          centerMapAndDraw(lng, lat, g.formattedAddress || address);
          if (statusEl) statusEl.textContent = '已定位: ' + (g.formattedAddress || address).slice(0, 30);
          var radius = AppState.searchRadius;
          showToast('已定位到「' + (g.formattedAddress || address).slice(0, 20) + '」，正在搜索周边 ' + radius + ' 公里内小区...', 'info', 2000);
          setTimeout(function() {
            EventBus.emit('search:radius', { center: [lng, lat], radiusKm: radius });
          }, 600);
          return;
        }
      }
      _locateViaCityFallbackV2(address, statusEl);
    });
  } catch (e) {
    if (!done) { done = true; clearTimeout(tid); _locateViaCityFallbackV2(address, statusEl); }
  }
}

/**
 * 城市坐标兜底 V2
 */
function _locateViaCityFallbackV2(address, statusEl) {
  // 优先尝试本地匹配（比城市兜底更精确）
  var matches = _localMatchAddress(address);
  if (matches.length > 0) {
    // 按匹配质量排序：名称完全匹配 > 名称包含 > 其他
    matches.sort(function(a, b) {
      var aExact = a.name === address ? 1 : 0;
      var bExact = b.name === address ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.name.length - a.name.length; // 长名称优先（更具体）
    });
    var m = matches[0];
    if (!isNaN(m.lng) && !isNaN(m.lat)) {
      centerMapAndDraw(m.lng, m.lat, m.name);
      if (statusEl) statusEl.textContent = '已定位: ' + m.name;
      var mr = AppState.searchRadius;
      showToast('已定位到「' + m.name + '」，正在搜索周边 ' + mr + ' 公里内小区...', 'info', 2000);
      setTimeout(function() {
        EventBus.emit('search:radius', { center: [m.lng, m.lat], radiusKm: mr });
      }, 600);
      return;
    }
  }
  // 本地匹配失败，退到城市坐标
  var cityNames = Object.keys(CITY_COORDS);
  for (var i = 0; i < cityNames.length; i++) {
    if (address.indexOf(cityNames[i]) >= 0) {
      var c = CITY_COORDS[cityNames[i]];
      centerMapAndDraw(c[0], c[1], cityNames[i] + '市');
      if (statusEl) statusEl.textContent = '已定位: ' + cityNames[i] + '市（精确地址未找到）';
      var radius = AppState.searchRadius;
      showToast('精确地址未找到，已定位到「' + cityNames[i] + '市」中心，正在搜索周边 ' + radius + ' 公里...', 'warning', 3000);
      setTimeout(function() {
        EventBus.emit('search:radius', { center: [c[0], c[1]], radiusKm: radius });
      }, 600);
      return;
    }
  }
  if (statusEl) statusEl.textContent = '未找到该地址';
  showToast('未找到「' + address.slice(0, 25) + '」，请尝试输入城市名（如"深圳市南山区"）或从建议列表中选择', 'error', 5000);
}

/**
 * 中国主要城市坐标硬编码兜底
 * 当所有 API 方式都失败时，至少能定位到城市级别
 * @param {string} address
 * @param {HTMLElement} statusEl
 * @private
 */
var CITY_COORDS = {
  '深圳': [113.95, 22.55],
  '广州': [113.26, 23.13],
  '北京': [116.40, 39.90],
  '上海': [121.47, 31.23],
  '杭州': [120.15, 30.28],
  '成都': [104.07, 30.57],
  '武汉': [114.30, 30.60],
  '南京': [118.80, 32.06],
  '重庆': [106.55, 29.57],
  '西安': [108.94, 34.26],
  '长沙': [112.94, 28.23],
  '苏州': [120.59, 31.30],
  '东莞': [113.75, 23.05],
  '佛山': [113.12, 23.02],
  '珠海': [113.58, 22.27],
  '惠州': [114.42, 23.11],
  '中山': [113.38, 22.52],
  '厦门': [118.09, 24.48],
  '福州': [119.30, 26.08],
  '天津': [117.20, 39.13],
  '青岛': [120.38, 36.07],
  '大连': [121.61, 38.91],
  '三亚': [109.51, 18.25],
  '海口': [110.20, 20.02],
  '昆明': [102.83, 24.88],
  '贵阳': [106.71, 26.57],
  '南宁': [108.37, 22.82],
  '合肥': [117.23, 31.82],
  '济南': [117.00, 36.67],
  '郑州': [113.65, 34.76],
  '南昌': [115.86, 28.68],
  '沈阳': [123.43, 41.80],
  '哈尔滨': [126.53, 45.80],
  '长春': [125.32, 43.90],
  '香港': [114.17, 22.28],
  '澳门': [113.55, 22.19]
};

/**
 * 从地址中提取城市名（如 "深圳市" → "深圳市"）
 * @param {string} address
 * @returns {string}
 * @private
 */
function _extractCity(address) {
  var match = address.match(/^(.+?市)/);
  return match ? match[1] : address;
}

/**
 * 从多个 POI 结果中选出最佳匹配
 * @param {Array} pois
 * @param {string} address
 * @returns {Object|null}
 * @private
 */
function _pickBestPoi(pois, address) {
  if (!pois || pois.length === 0) return null;
  if (pois.length === 1) return pois[0];
  var keywords = address.replace(/[省市]/g, '').split(/[\s,，、]+/).filter(function(k) { return k.length >= 2; });
  for (var i = 0; i < keywords.length; i++) {
    for (var j = 0; j < pois.length; j++) {
      if (pois[j].name && pois[j].name.indexOf(keywords[i]) >= 0) return pois[j];
    }
  }
  return pois[0];
}

/**
 * 统一地图跳转函数（三处共用）
 * V5.1 终极可靠修复（2026-08-12）：
 *   1. 拆解 V5.0 的 setZoomAndCenter 跨度大调用（10→15→19），
 *      改为「setStatus(3D) 等待视图重建 → setCenter+setZoom 小步快跑」
 *   2. 关键修复：setZoomAndCenter 在 2D→3D 切换瞬间被高德吞掉，
 *      所以先 setStatus 等待 100ms 重建完成，再分步 setCenter/setZoom
 *   3. 2 段可视化动画：
 *      t=0   : setStatus(3D) + 100ms 等待（视图重建）
 *      t=100 : setPitch(55) + setCenter + setZoom(10)  城市级
 *      t=900 : setZoomAndCenter(zoom, [lng, lat])     直接到楼宇级（已是 3D）
 *   4. 每步后都 _force3D 兜底，确保 3D 不被重置
 *   5. moveend 监听器限制 6 次，避免死循环
 * 行为：
 *   - t=0   : Toast「🚀 正在跳转到 XX...」, setStatus(3D)
 *   - t=100 : Toast「🌆 城市级：定位到 XX」, zoom=10
 *   - t=900 : Toast「🏘️ 楼宇级：放大到具体楼」, zoom=19
 *   - t=1500: 偏差校验 + 罗盘定位
 * @param {number} lng - 经度
 * @param {number} lat - 纬度
 * @param {number} zoom - 最终缩放级别（默认 17，看清具体楼宇）
 */
function flyToLocation(lng, lat, zoom) {
  // ===== V6.0 BUG-01 第一层防御：用 CoordGuard 统一校验 =====
  var map = AppState.map;
  if (!map) {
    console.error('[flyToLocation] ❌ 地图实例不存在，AppState.map 为空');
    if (window.showToast) showToast('地图未加载，请先配置 API Key', 'error', 3000);
    return;
  }

  // 防御性：API 是否就绪
  if (typeof map.setCenter !== 'function' || typeof map.setZoom !== 'function') {
    console.error('[flyToLocation] ❌ 地图 API 异常：setCenter/setZoom 不可用');
    if (window.showToast) showToast('地图 API 异常', 'error', 3000);
    return;
  }

  // 入口坐标校验：NaN/Infinity/0/超范围 全部拦截
  if (!window.CoordGuard || !window.CoordGuard.isValidLngLat(lng, lat)) {
    console.error('[flyToLocation] ❌ 入口坐标被拦截: lng=' + lng + ' lat=' + lat);
    if (window.showToast) showToast('小区坐标无效，无法跳转', 'error', 3000);
    return;
  }

  // 强制 Number 化（字符串/对象都能处理）
  lng = Number(lng);
  lat = Number(lat);
  zoom = Number(zoom) || 17;

  console.log('[flyToLocation] ▶ V6.0 开始跳转: 目标 lng=' + lng.toFixed(6) + ' lat=' + lat.toFixed(6) + ' zoom=' + zoom);

  // ===== 步骤 2: Toast 进度提示（立即）=====
  var communityName = (AppState.selectedCommunity && AppState.selectedCommunity.name) || '目标位置';
  if (window.showToast) {
    showToast('🚀 正在跳转到「' + communityName.slice(0, 12) + '」...', 'info', 800);
  }

  // ===== 步骤 3: 工具函数 =====
  var _force3D = function() {
    try {
      map.setStatus({ viewMode: '3D', showBuildingBlock: true });
      map.setPitch(55);
      map.setRotation(0);
    } catch(e) { /* 静默 */ }
  };

  // ===== 步骤 4: 注册 moveend 监听器（仅在最终阶段用一次）=====
  // 关键：只在 t=900 那次跳转后监听，限制 6 次后自动解绑
  AppState._flyMoveEndCount = 0;
  AppState._flyMaxMoveEnd = 6;
  var moveEndHandler = function() {
    AppState._flyMoveEndCount++;
    console.log('[flyToLocation] moveend #' + AppState._flyMoveEndCount + ' → 强制 3D');
    _force3D();
    if (AppState._flyMoveEndCount >= AppState._flyMaxMoveEnd) {
      try { map.off('moveend', moveEndHandler); } catch(e) {}
    }
  };

  // ===== 步骤 5: 阶段 A (t=0) - 切换 3D 模式 =====
  try {
    var currentStatus = map.getStatus ? map.getStatus() : null;
    var isAlready3D = currentStatus && currentStatus.viewMode === '3D';
    console.log('[flyToLocation] 阶段 A: 当前 viewMode=' + (currentStatus ? currentStatus.viewMode : '?') + ' → 切换 3D');
    map.setStatus({ viewMode: '3D', showBuildingBlock: true });
    if (!isAlready3D) {
      setTimeout(function() {
        try { map.setPitch(55); } catch(e) {}
      }, 100);
    } else {
      try { map.setPitch(55); } catch(e) {}
    }
  } catch(e) {
    console.error('[flyToLocation] 阶段 A setStatus 失败:', e.message);
  }

  // ===== 步骤 6: 阶段 B (t=150ms) - 先 setCenter + setZoom(10) 城市级 =====
  // V6.0: 每阶段都通过 CoordGuard.safeSetCenter/safeSetZoom，不让 NaN 穿透到高德
  setTimeout(function() {
    // 二次校验：lng/lat 在闭包中被篡改时再次拦截
    if (!window.CoordGuard.isValidLngLat(lng, lat)) {
      console.error('[flyToLocation] ❌ 阶段 B 坐标已失效: lng=' + lng + ' lat=' + lat);
      return;
    }
    console.log('[flyToLocation] ⏱️ 阶段 B (城市级): setCenter + setZoom(10)');
    if (window.showToast) {
      showToast('🌆 城市级：定位到「' + communityName.slice(0, 12) + '」', 'info', 700);
    }
    _force3D();
    var okB = window.CoordGuard.safeSetCenter(map, lng, lat);
    if (okB) {
      window.CoordGuard.safeSetZoom(map, 10);
      AppState.lastValidLngLat = [lng, lat];  // V6.0 BUG-01 兜底：记下有效坐标
      console.log('[flyToLocation] ✅ 阶段 B setCenter+setZoom(10) 已调用');
    } else {
      // 兜底：原子操作
      var okAtom = window.CoordGuard.safeSetZoomAndCenter(map, 10, lng, lat);
      if (okAtom) {
        AppState.lastValidLngLat = [lng, lat];
      } else {
        console.error('[flyToLocation] ❌ 阶段 B 所有 setCenter 路径都失败');
      }
    }
    setTimeout(function() { _force3D(); }, 100);
  }, 150);

  // ===== 步骤 7: 阶段 C (t=900ms) - 放大到楼宇级 =====
  setTimeout(function() {
    if (!window.CoordGuard.isValidLngLat(lng, lat)) {
      console.error('[flyToLocation] ❌ 阶段 C 坐标已失效');
      return;
    }
    console.log('[flyToLocation] ⏱️ 阶段 C (楼宇级): setZoomAndCenter(' + zoom + ')');
    if (window.showToast) {
      showToast('🏘️ 楼宇级：放大到具体楼栋', 'info', 800);
    }
    _force3D();
    try { map.on('moveend', moveEndHandler); } catch(e) {}

    var okC = window.CoordGuard.safeSetZoomAndCenter(map, zoom, lng, lat);
    if (okC) {
      AppState.lastValidLngLat = [lng, lat];
      console.log('[flyToLocation] ✅ 阶段 C setZoomAndCenter(' + zoom + ') 已调用');
    } else {
      // 兜底：分步调用
      var okCSplit = window.CoordGuard.safeSetCenter(map, lng, lat);
      if (okCSplit) {
        window.CoordGuard.safeSetZoom(map, zoom);
        AppState.lastValidLngLat = [lng, lat];
        console.log('[flyToLocation] ✅ 阶段 C setCenter+setZoom 兜底成功');
      } else {
        console.error('[flyToLocation] ❌ 阶段 C 全部失败，尝试回退到 lastValidLngLat');
        // V6.0 BUG-01 终极兜底：使用上一次有效坐标
        if (AppState.lastValidLngLat && window.CoordGuard.isValidLngLat(AppState.lastValidLngLat[0], AppState.lastValidLngLat[1])) {
          window.CoordGuard.safeSetCenter(map, AppState.lastValidLngLat[0], AppState.lastValidLngLat[1]);
          console.warn('[flyToLocation] ⚠️ 已回退到 lastValidLngLat');
        }
      }
    }
    setTimeout(function() { _force3D(); }, 200);
    setTimeout(function() { _force3D(); }, 500);
  }, 900);

  // ===== 步骤 8: 最终验证 (t=1600ms) - 偏差校验 + 罗盘定位 =====
  setTimeout(function() {
    try {
      try { map.off('moveend', moveEndHandler); } catch(e) {}
      _force3D();

      var c = map.getCenter();
      var z = map.getZoom();
      var p = map.getPitch();
      var r = map.getRotation();
      var dist = -1;
      if (c && !isNaN(c.lng) && !isNaN(c.lat)) {
        var dx = (c.lng - lng) * 111000 * Math.cos(lat * Math.PI / 180);
        var dy = (c.lat - lat) * 111000;
        dist = Math.sqrt(dx * dx + dy * dy);
      } else {
        // V6.0 BUG-01: map.getCenter() 返回了 NaN，主动回退到 lastValidLngLat
        console.error('[flyToLocation] ❌ map.getCenter() 返回非法值，回退到 lastValidLngLat');
        if (AppState.lastValidLngLat) {
          window.CoordGuard.safeSetCenter(map, AppState.lastValidLngLat[0], AppState.lastValidLngLat[1]);
          c = map.getCenter();
        }
      }

      console.log('[flyToLocation] 🎯 跳转完成: center=' + (c ? c.lng.toFixed(4) : '?') + ',' + (c ? c.lat.toFixed(4) : '?') +
        ' zoom=' + z + ' pitch=' + p + ' rotation=' + r + ' 偏差=' + dist.toFixed(0) + '米');

      // 显示成功/警告 Toast
      if (window.showToast) {
        if (dist >= 0 && dist < 200) {
          showToast('✅ 已定位到「' + communityName.slice(0, 12) + '」具体楼栋', 'success', 2500);
        } else if (dist >= 0 && dist < 1000) {
          showToast('⚠️ 已接近目标（偏差 ' + dist.toFixed(0) + '米）', 'warning', 2500);
        } else if (dist >= 1000) {
          showToast('❌ 跳转偏差较大（' + dist.toFixed(0) + '米），请重试', 'error', 3000);
        } else {
          showToast('✅ 跳转完成（zoom=' + z + ', pitch=' + p + '）', 'success', 2500);
        }
      }

      // 重置计数器
      AppState._flyMoveEndCount = 0;

      // 最终罗盘定位
      if (AppState.selectedCommunity && window.FengShuiCompass && window.FengShuiCompass.lockToCommunity) {
        try {
          window.FengShuiCompass.lockToCommunity(AppState.selectedCommunity);
        } catch(e) {
          console.warn('[flyToLocation] 罗盘定位失败:', e.message);
        }
      }
    } catch(e) {
      console.error('[flyToLocation] ❌ 最终兜底失败:', e.message);
    }
  }, 1600);
}

/**
 * 地图居中并绘制搜索半径圆
 * @param {number} lng - 经度
 * @param {number} lat - 纬度
 * @param {string} name - 地点名称
 */
function centerMapAndDraw(lng, lat, name) {
  var map = AppState.map;
  if (!map) return;

  // 确保坐标是数字
  lng = Number(lng);
  lat = Number(lat);
  if (isNaN(lng) || isNaN(lat)) {
    console.warn('[centerMapAndDraw] 坐标无效: lng=' + lng + ' lat=' + lat);
    return;
  }

  try {
    AppState.searchCenter = [lng, lat];

    // 绘制半径圆
    drawSearchCircle([lng, lat], AppState.searchRadius);

    // 地图跳转
    flyToLocation(lng, lat, 15);

    // 更新底部状态
    updateFooter({ coords: lng.toFixed(4) + ', ' + lat.toFixed(4) });
  } catch (e) {
    console.error('[centerMapAndDraw] 跳转失败:', e.message || e);
  }
}

/**
 * 绘制/更新搜索半径圆
 * @param {Array<number>} center - [lng, lat]
 * @param {number} radiusKm - 半径（公里）
 */
function drawSearchCircle(center, radiusKm) {
  var map = AppState.map;
  if (!map || !center) return;

  // 清除旧圆
  if (AppState.searchCircle) {
    map.remove(AppState.searchCircle);
    AppState.searchCircle = null;
  }

  try {
    AppState.searchCircle = new AMap.Circle({
      center: center,
      radius: radiusKm * 1000,  // 转换为米
      strokeColor: '#2563eb',
      strokeWeight: 2,
      strokeOpacity: 0.7,
      strokeStyle: 'dashed',
      fillColor: '#2563eb',
      fillOpacity: 0.08,
      zIndex: 10
    });
    map.add(AppState.searchCircle);
  } catch (e) {
    console.warn('[QuickSearch] 绘制搜索圆失败:', e.message);
  }
}

/**
 * 清除搜索半径圆
 */
function clearSearchCircle() {
  if (AppState.searchCircle && AppState.map) {
    AppState.map.remove(AppState.searchCircle);
    AppState.searchCircle = null;
  }
  AppState.searchCenter = null;
}

// ==================== 小区列表渲染 ====================

/**
 * 获取小区的评估数据（从缓存或 AppState 中查找）
 * @param {Object} community - 小区数据
 * @returns {Object|null} 评估数据，未评估返回 null
 */
function getCommunityEvaluation(community) {
  if (!community) return null;
  const id = community.id || community.name;
  // 优先从 AppState.evaluations 查找
  if (AppState.evaluations && AppState.evaluations[id]) {
    return AppState.evaluations[id];
  }
  // 尝试从社区对象的 evaluation 属性查找
  if (community.evaluation) {
    return community.evaluation;
  }
  return null;
}

/**
 * 获取评分对应的 CSS 类名
 * @param {number} score
 * @returns {string}
 */
function getScoreClass(score) {
  if (score >= 80) return 'score-excellent';
  if (score >= 65) return 'score-good';
  if (score >= 50) return 'score-medium';
  return 'score-poor';
}

/**
 * 渲染小区列表
 * @param {Array} communities - 小区数据数组
 */
function renderCommunityList(communities) {
  const listEl = document.getElementById('community-list');
  const countEl = document.getElementById('community-count');
  if (!listEl) return;

  // V6.0 BUG-04：保留原始全集，state.communities 存过滤后
  AppState.allCommunities = communities;
  AppState.communities = communities;  // 初始为全集（render 完成后会被 filter 覆盖）

  // 更新计数
  if (countEl) {
    countEl.textContent = String(communities.length);
  }

  if (communities.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🔍</div>
        <p class="empty-text">未找到小区</p>
        <p class="empty-hint">请尝试调整圈选范围或搜索条件</p>
      </div>`;
    return;
  }

  // 获取筛选条件
  const minScore = parseInt(document.getElementById('filter-min-score')?.value) || 0;
  const sort = document.getElementById('filter-sort')?.value || 'score-desc';
  const filterLayoutType = document.getElementById('filter-layout-type')?.value || '';
  const filterZeroGod = document.getElementById('filter-zero-god')?.value || '';

  // 始终自动评估（避免默认筛选条件把未评估小区全部过滤掉）
  var needsEval = communities.some(function(c) { return !getCommunityEvaluation(c); });
  if (needsEval && window.SurroundingAnalysis) {
    // V6.0: autoEvaluateCommunities 改为 async，不阻塞首屏渲染
    autoEvaluateCommunities(communities).then(function() {
      // 评估完成后再次 render，让 UI 标签刷新
      if (AppState.allCommunities === communities) {
        _doRenderList(communities, minScore, sort, filterLayoutType, filterZeroGod);
      }
    }).catch(function(e) {
      console.warn('[renderCommunityList] 异步评估失败:', e && e.message);
    });
  }

  // 同步先 render 一遍（数据不足的小区也会显示「数据不足」徽章）
  _doRenderList(communities, minScore, sort, filterLayoutType, filterZeroGod);
}

/**
 * V6.0 BUG-04：把 listEl.innerHTML 与 state.communities 同步
 * 实际过滤写入 AppState.communities
 */
function _doRenderList(communities, minScore, sort, filterLayoutType, filterZeroGod) {
  const listEl = document.getElementById('community-list');
  const countEl = document.getElementById('community-count');
  if (!listEl) return;

  // 筛选
  let filtered = communities.filter(c => {
    const score = c.score || c.fengshuiScore || 0;

    // 评分筛选
    if (score < minScore) return false;

    // 动气局筛选：检查已评估小区的动气局类型
    if (filterLayoutType) {
      const evalData = getCommunityEvaluation(c);
      if (!evalData || !evalData.layoutType) return false;
      if (evalData.layoutType.type !== filterLayoutType) return false;
    }

    // 零神收气方筛选：检查门朝向是否在指定零神方位
    if (filterZeroGod) {
      const evalData = getCommunityEvaluation(c);
      if (!evalData || !evalData.zeroPositiveCheck) return false;
      if (evalData.zeroPositiveCheck.type !== 'zeroGod') return false;
      if (evalData.zeroPositiveCheck.direction !== filterZeroGod) return false;
    }

    return true;
  });

  // 排序
  filtered.sort((a, b) => {
    const scoreA = a.score || a.fengshuiScore || 0;
    const scoreB = b.score || b.fengshuiScore || 0;
    const nameA = a.name || '';
    const nameB = b.name || '';

    switch (sort) {
      case 'score-asc': return scoreA - scoreB;
      case 'name-asc': return nameA.localeCompare(nameB, 'zh');
      case 'score-desc':
      default: return scoreB - scoreA;
    }
  });

  // V6.0 BUG-04：过滤后立即写入 state.communities，让收藏夹/导出读到一致数据
  AppState.communities = filtered;
  if (countEl) {
    countEl.textContent = String(filtered.length);
  }

  // 渲染
  let html = '';
  filtered.forEach((community, index) => {
    const score = community.score || community.fengshuiScore || 0;
    const scoreClass = getScoreClass(score);
    const isSelected = AppState.selectedCommunity &&
      (AppState.selectedCommunity.id === community.id || AppState.selectedCommunity.name === community.name);
    // 用社区唯一标识（name+lng+lat）代替 index，解决筛选后索引不匹配的问题
    const commKey = encodeURIComponent(community.name + '|' + (community.lng || 0) + '|' + (community.lat || 0));

    html += `
      <div class="community-card ${isSelected ? 'selected' : ''}"
           data-community-key="${commKey}"
           onclick="window.FengShuiApp.selectCommunityByKey('${commKey}')">
        <div class="community-card-header">
          <span class="community-card-name">${escapeHtml(community.name || '未知小区')}</span>
          <span class="score-badge ${scoreClass}">${score}</span>
        </div>
        <div class="community-card-address">${escapeHtml(community.address || '')}</div>
        <div class="community-card-footer">
          <div class="community-card-tags">
            ${renderTags(community)}
          </div>
          <button class="btn-fav-star ${window.FavoritesManager && window.FavoritesManager.isFavorited(community) ? 'btn-fav-star--active' : ''}"
            title="${window.FavoritesManager && window.FavoritesManager.isFavorited(community) ? '取消收藏' : '添加到收藏夹'}"
            onclick="event.stopPropagation(); window.FengShuiApp.toggleFavoriteByKey('${commKey}')">
            ${window.FavoritesManager && window.FavoritesManager.isFavorited(community) ? '★' : '☆'}
          </button>
        </div>
      </div>`;
  });

  listEl.innerHTML = html;
}

/**
 * 渲染标签
 * @param {Object} community
 * @returns {string}
 */
function renderTags(community) {
  const tags = [];
  if (community.type) tags.push(community.type);
  // 距离：优先使用 km 显示，回退到 m 显示
  if (community.distanceKm != null) {
    tags.push(community.distanceKm.toFixed(1) + 'km');
  } else if (community.distance != null) {
    // 兼容旧数据（以米为单位）
    var distKm = community.distance / 1000;
    tags.push(distKm.toFixed(1) + 'km');
  }

  // V6.0 BUG-02：仅展示「数据充分」的真实评估标签
  // 0 POI / 评估失败时显示「数据不足·需现场验证」徽章，**绝不展示虚假标签**
  const evalData = getCommunityEvaluation(community);
  if (evalData) {
    if (evalData.dataSufficient === false) {
      // 数据不足：显眼提示，提示用户这是真实情况而非 Bug
      tags.push('⚠️ 数据不足·需现场验证');
    } else {
      // 数据充分：展示真实评估结果
      if (evalData.layoutType) {
        const layoutLabel = evalData.layoutType.name || evalData.layoutType.type;
        tags.push(layoutLabel);
      }
      if (evalData.zeroPositiveCheck && evalData.zeroPositiveCheck.type === 'zeroGod') {
        tags.push('收' + evalData.zeroPositiveCheck.direction + '气');
      }
    }
  }

  return tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('');
}

/**
 * HTML 转义
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ==================== 自动评估 ====================

/**
 * 对未评估的小区进行自动评估（用于筛选功能）
 * 生成模拟的 layoutType、zeroPositiveCheck 和评分数据
 * @param {Array} communities - 小区列表
 */
/**
 * V6.0 BUG-02 重写：删除全部 hash 硬编码占位数据
 * ============================================================
 * V5.1 及之前：使用 nameHash + index%6 硬编码生成「U型局」「收北气」等标签
 *              这违反全局规则 0.5「严禁使用模拟数据」，并误导用户做购房决策
 *
 * V6.0 新逻辑：
 * 1. 调用 SurroundingAnalysis.analyzeCommunity(community) 真实分析
 * 2. 当 POI 数据为 0 时，标记 dataSufficient=false，UI 显示「数据不足·需现场验证」徽章
 * 3. 不再伪造 layoutType / zeroPositiveCheck / score
 * 4. V6.1 真实数据源接入后，本函数会自动产出真实评估
 * ============================================================
 */
async function autoEvaluateCommunities(communities) {
  if (!communities || communities.length === 0) return;
  if (!window.FengShuiEngine || !window.FengShuiEngine.rules) {
    console.warn('[autoEvaluate] 引擎未就绪，跳过自动评估');
    return;
  }
  if (!window.SurroundingAnalysis || typeof window.SurroundingAnalysis.analyzeCommunity !== 'function') {
    console.warn('[autoEvaluate] 周边分析模块未就绪，跳过');
    return;
  }

  // API Key 兜底：从 AppState 取
  var apiKey = (window.FengShuiApp && window.FengShuiApp.state && window.FengShuiApp.state.apiKey) ||
               (AppState && AppState.apiKey) || window.DEFAULT_API_KEY;

  const engine = window.FengShuiEngine;

  // 初始化 AppState.evaluations
  if (!AppState.evaluations) {
    AppState.evaluations = {};
  }

  let evaluatedCount = 0;
  let insufficientCount = 0;

  for (let i = 0; i < communities.length; i++) {
    const community = communities[i];

    // 跳过已评估的
    const existingEval = getCommunityEvaluation(community);
    if (existingEval) continue;

    // V6.0 BUG-01 防御：坐标无效直接标「数据不足」
    if (!window.CoordGuard || !window.CoordGuard.isValidLngLat(community.lng, community.lat)) {
      community.evaluation = _makeInsufficientEval(community, '坐标无效');
      community.score = 0;
      community.scoreLevel = 'neutral';
      community.evaluated = true;
      AppState.evaluations[community.id || community.name] = community.evaluation;
      insufficientCount++;
      continue;
    }

    try {
      // 真实分析：调用周边分析 + 引擎（不再有 hash 占位）
      const surrounding = await window.SurroundingAnalysis.analyzeCommunity(community, apiKey, 0);

      // 汇总 POI 数量
      const roadCount = (surrounding && surrounding.roadAnalysis && surrounding.roadAnalysis.roads) ? surrounding.roadAnalysis.roads.length : 0;
      const waterCount = (surrounding && surrounding.waterAnalysis && surrounding.waterAnalysis.waterBodies) ? surrounding.waterAnalysis.waterBodies.length : 0;
      const buildCount = (surrounding && surrounding.buildingAnalysis) ?
        ((surrounding.buildingAnalysis.leftBuildings || []).length + (surrounding.buildingAnalysis.rightBuildings || []).length) : 0;
      const totalPOI = roadCount + waterCount + buildCount;

      if (totalPOI === 0) {
        // V6.0 规则 0.5：0 POI 时不伪造评估，显示「数据不足·需现场验证」
        community.evaluation = _makeInsufficientEval(community, '周边 1km 内未检索到风水相关 POI（道路/水体/建筑）');
        community.score = 0;
        community.scoreLevel = 'neutral';
        community.evaluated = true;
        AppState.evaluations[community.id || community.name] = community.evaluation;
        insufficientCount++;
        continue;
      }

      // V6.4 优先调用后端评估
      var backendResult = await _callBackendEvaluate(community, surrounding, AppState.backendBaseUrl);

      if (backendResult) {
        // 后端评估成功 → 使用后端结果
        community.evaluation = _convertBackendEvalToFrontend(backendResult, community, surrounding);
        community.score = community.evaluation.totalScore;
        community.scoreLevel = community.evaluation.cssClass;
        community.evaluated = true;
        AppState.evaluations[community.id || community.name] = community.evaluation;
        evaluatedCount++;
      } else {
        // V6.4 后端不可用 → 回退到 V6.0 前端临时评分
        console.log('[autoEvaluate] 后端不可用，使用前端评估:', community.name);
        const realLayoutScore = _calcLayoutFromBuildings(surrounding.buildingAnalysis);
        const realZeroPosScore = _calcZeroPositiveFromWater(surrounding.waterAnalysis, 0);
        const realSurroundingScore = _calcSurroundingScore(roadCount, waterCount, buildCount);

        const totalScore = Math.round(realLayoutScore * 0.3 + realZeroPosScore * 0.4 + realSurroundingScore * 0.3);

        const level = totalScore >= 65 ? '推荐' : totalScore >= 50 ? '一般' : '不推荐';
        const cssClass = totalScore >= 65 ? 'recommended' : totalScore >= 50 ? 'neutral' : 'not-recommended';

        // 真实布局类型（仅当有建筑数据时）
        const layoutType = realLayoutScore > 0 ? {
          type: realLayoutScore >= 70 ? 'uJu' : realLayoutScore >= 55 ? 'siXiang' : 'liangYi',
          name: realLayoutScore >= 70 ? 'U型局' : realLayoutScore >= 55 ? '四象局' : '两仪局',
          description: '基于真实建筑分布计算'
        } : null;

        // 真实零正神检查
        const zeroPositiveCheck = surrounding.waterAnalysis && surrounding.waterAnalysis.zeroPositiveCheck ? surrounding.waterAnalysis.zeroPositiveCheck : null;

        community.evaluation = {
          totalScore: totalScore,
          baseScore: realLayoutScore,
          totalBonuses: 0,
          totalPenalties: 0,
          bonuses: [],
          penalties: [],
          level: level,
          color: '',
          cssClass: cssClass,
          breakdown: '布局 ' + realLayoutScore + ' + 零正神 ' + realZeroPosScore + ' + 周边 ' + realSurroundingScore,
          layoutType: layoutType,
          zeroPositiveCheck: zeroPositiveCheck,
          houseInfo: {
            name: community.name,
            address: community.address || '',
            lng: community.lng,
            lat: community.lat
          },
          surrounding: surrounding,
          evaluatedAt: new Date().toISOString(),
          isAutoEvaluated: true,
          dataSufficient: true
        };
        community.score = totalScore;
        community.scoreLevel = cssClass;
        community.evaluated = true;
        AppState.evaluations[community.id || community.name] = community.evaluation;
        evaluatedCount++;
      }
    } catch (e) {
      console.error('[autoEvaluate] ' + community.name + ' 评估失败:', e.message);
      community.evaluation = _makeInsufficientEval(community, '评估异常: ' + e.message);
      community.score = 0;
      community.scoreLevel = 'neutral';
      community.evaluated = true;
      AppState.evaluations[community.id || community.name] = community.evaluation;
      insufficientCount++;
    }
  }

  console.log('[autoEvaluate] V6.0 完成：真实评估 ' + evaluatedCount + ' 个，数据不足 ' + insufficientCount + ' 个');
}

/**
 * V6.0 构造「数据不足」评估对象
 * 绝不伪造数据，只给真实提示
 */
function _makeInsufficientEval(community, reason) {
  return {
    totalScore: 0,
    baseScore: 0,
    totalBonuses: 0,
    totalPenalties: 0,
    bonuses: [],
    penalties: [],
    level: '数据不足',
    color: 'gray',
    cssClass: 'insufficient',
    breakdown: '',
    layoutType: null,
    zeroPositiveCheck: null,
    houseInfo: {
      name: community.name,
      address: community.address || '',
      lng: community.lng,
      lat: community.lat
    },
    evaluatedAt: new Date().toISOString(),
    isAutoEvaluated: true,
    dataSufficient: false,
    insufficientReason: reason || 'POI 数据不足'
  };
}

/**
 * V6.4 调用后端评估 API
 * @param {Object} community - 小区数据
 * @param {Object} surrounding - 周边分析结果（含 POI 数据）
 * @param {string} [baseUrl] - 后端地址
 * @returns {Promise<Object|null>} 后端评估结果，失败返回 null
 */
async function _callBackendEvaluate(community, surrounding, baseUrl) {
  baseUrl = baseUrl || AppState.backendBaseUrl || 'http://localhost:8766';

  // 从 surrounding 中提取 POI 数据
  var pois = [];

  // 道路 POI
  if (surrounding && surrounding.roadAnalysis && surrounding.roadAnalysis.roads) {
    surrounding.roadAnalysis.roads.forEach(function(r) {
      pois.push({
        id: 'road_' + (r.name || Math.random()),
        name: r.name || '',
        type: '道路',
        category: '道路',
        lng: r.points && r.points[0] ? r.points[0][0] : community.lng,
        lat: r.points && r.points[0] ? r.points[0][1] : community.lat,
        address: r.address || '',
        distance_m: r.distance || 0
      });
    });
  }

  // 水体 POI
  if (surrounding && surrounding.waterAnalysis && surrounding.waterAnalysis.waterBodies) {
    surrounding.waterAnalysis.waterBodies.forEach(function(w) {
      pois.push({
        id: 'water_' + (w.name || Math.random()),
        name: w.name || '',
        type: '水系',
        category: '水系',
        lng: community.lng,
        lat: community.lat,
        address: w.address || '',
        distance_m: w.distance || 0
      });
    });
  }

  // 建筑 POI
  if (surrounding && surrounding.buildingAnalysis) {
    var ba = surrounding.buildingAnalysis;
    (ba.leftBuildings || []).forEach(function(b) {
      pois.push({
        id: 'bld_left_' + (b.name || Math.random()),
        name: b.name || '',
        type: '建筑',
        category: '住宅',
        lng: community.lng,
        lat: community.lat,
        address: b.address || '',
        distance_m: b.distance || 0
      });
    });
    (ba.rightBuildings || []).forEach(function(b) {
      pois.push({
        id: 'bld_right_' + (b.name || Math.random()),
        name: b.name || '',
        type: '建筑',
        category: '住宅',
        lng: community.lng,
        lat: community.lat,
        address: b.address || '',
        distance_m: b.distance || 0
      });
    });
  }

  // 无 POI 不调用后端
  if (pois.length === 0) {
    return null;
  }

  var communityId = community.id || (community.name + '_' + community.lng + '_' + community.lat);

  try {
    var controller = new AbortController();
    var timeoutId = setTimeout(function() { controller.abort(); }, 8000);

    var resp = await fetch(baseUrl + '/api/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        community_id: communityId,
        community_name: community.name || '',
        community_address: community.address || '',
        lng: community.lng,
        lat: community.lat,
        pois: pois
      }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!resp.ok) {
      console.warn('[BackendEvaluate] 后端返回状态码:', resp.status);
      return null;
    }

    var data = await resp.json();
    console.log('[BackendEvaluate] 后端评估完成:', community.name, '总分:', data.total_score);
    return data;
  } catch (e) {
    console.warn('[BackendEvaluate] 后端评估调用失败，将回退到前端评估:', e.message);
    return null;
  }
}

/**
 * V6.4 将后端评估结果转换为前端格式
 * @param {Object} backendResult - 后端 /api/evaluate 返回的 JSON
 * @param {Object} community - 小区数据
 * @param {Object} [surrounding] - 周边分析结果（可选）
 * @returns {Object} 前端评估对象
 */
function _convertBackendEvalToFrontend(backendResult, community, surrounding) {
  if (!backendResult) {
    return _makeInsufficientEval(community, '后端评估返回空结果');
  }

  var totalScore = backendResult.total_score || 0;
  var layoutScore = backendResult.layout_score || 0;
  var zeroPosScore = backendResult.zero_positive_score || 0;
  var surroundingScore = backendResult.surrounding_score || 0;

  // 推荐等级
  var level = '不推荐';
  var cssClass = 'not-recommended';
  if (totalScore >= 80) {
    level = '强烈推荐';
    cssClass = 'highly-recommended';
  } else if (totalScore >= 65) {
    level = '推荐';
    cssClass = 'recommended';
  } else if (totalScore >= 50) {
    level = '一般';
    cssClass = 'neutral';
  }

  // 布局类型
  var layoutType = null;
  if (backendResult.layout_type) {
    layoutType = {
      type: backendResult.layout_type,
      name: backendResult.layout_name || backendResult.layout_type,
      baseScore: layoutScore,
      description: ''
    };
  }

  // 零正神检查
  var zeroPositiveCheck = null;
  if (backendResult.zero_god_direction || backendResult.positive_god_direction) {
    zeroPositiveCheck = {
      type: 'zeroGod',
      zeroGodDirection: backendResult.zero_god_direction || '',
      positiveGodDirection: backendResult.positive_god_direction || ''
    };
  }

  // 加分项/扣分项
  var bonuses = [];
  var penalties = [];
  if (backendResult.bonus_details && backendResult.bonus_details.length > 0) {
    backendResult.bonus_details.forEach(function(d) {
      bonuses.push({ id: 'backend_bonus', name: d, score: 5 });
    });
  }
  if (backendResult.issue_details && backendResult.issue_details.length > 0) {
    backendResult.issue_details.forEach(function(d) {
      penalties.push({ type: 'backend_issue', name: d, severity: 'medium', penalty: -10 });
    });
  }

  var breakdown = '布局 ' + layoutScore + ' + 零正神 ' + zeroPosScore + ' + 周边 ' + surroundingScore;

  var evaluation = {
    totalScore: totalScore,
    baseScore: layoutScore,
    totalBonuses: 0,
    totalPenalties: 0,
    bonuses: bonuses,
    penalties: penalties,
    level: level,
    color: '',
    cssClass: cssClass,
    breakdown: breakdown,
    layoutType: layoutType,
    zeroPositiveCheck: zeroPositiveCheck,
    houseInfo: {
      name: community.name,
      address: community.address || '',
      lng: community.lng,
      lat: community.lat
    },
    surrounding: surrounding || null,
    evaluatedAt: backendResult.evaluated_at || new Date().toISOString(),
    isAutoEvaluated: true,
    dataSufficient: backendResult.data_sufficient !== false,
    _source: 'backend',
    _backendRaw: backendResult
  };

  // 构建 details 和 pros/cons 用于 showReport
  evaluation.details = {
    '动气局分': layoutScore,
    '零正神分': zeroPosScore,
    '周边环境分': surroundingScore
  };
  evaluation.pros = (backendResult.bonus_details || []).slice();
  if (totalScore >= 65) {
    evaluation.pros.unshift('综合评分良好（' + totalScore + '分）');
  }
  evaluation.cons = (backendResult.issue_details || []).slice();
  if (totalScore < 50) {
    evaluation.cons.unshift('综合评分偏低（' + totalScore + '分）');
  }

  // 生成摘要
  var summaryParts = [];
  summaryParts.push('【' + community.name + '】风水评估摘要');
  summaryParts.push('综合评分：' + totalScore + '分 — ' + level);
  if (layoutType) {
    summaryParts.push('动气局：' + layoutType.name + '（基础分' + layoutScore + '）');
  }
  if (evaluation.pros.length > 0) {
    summaryParts.push('有利因素：' + evaluation.pros.join('、'));
  }
  if (evaluation.cons.length > 0) {
    summaryParts.push('需注意：' + evaluation.cons.join('、'));
  }
  if (totalScore >= 80) {
    summaryParts.push('结论：风水极佳，值得优先考虑。');
  } else if (totalScore >= 65) {
    summaryParts.push('结论：风水良好，整体适宜。');
  } else if (totalScore >= 50) {
    summaryParts.push('结论：风水一般，可考虑但需注意。');
  } else {
    summaryParts.push('结论：风水欠佳，建议慎重考虑。');
  }
  evaluation.summary = summaryParts.join('\n');

  return evaluation;
}

/**
 * V6.4 探测后端是否可用
 * @param {string} [baseUrl]
 * @returns {Promise<boolean>}
 */
async function _probeBackend(baseUrl) {
  baseUrl = baseUrl || AppState.backendBaseUrl || 'http://localhost:8766';
  try {
    var controller = new AbortController();
    var timeoutId = setTimeout(function() { controller.abort(); }, 1500);
    var resp = await fetch(baseUrl + '/api/health', { signal: controller.signal });
    clearTimeout(timeoutId);
    return resp.ok;
  } catch (e) {
    return false;
  }
}

/**
 * V6.0 真实布局评分：基于建筑分布
 */
function _calcLayoutFromBuildings(buildingAnalysis) {
  if (!buildingAnalysis) return 0;
  var left = buildingAnalysis.leftBuildings || [];
  var right = buildingAnalysis.rightBuildings || [];
  if (left.length === 0 && right.length === 0) return 0;
  // 简单启发式：左右都有的视为较好（U/四象），单边视为一般（两仪），全无视为 0
  if (left.length > 0 && right.length > 0) return 70;
  if (left.length > 0 || right.length > 0) return 50;
  return 0;
}

/**
 * V6.0 真实零正神评分：基于水体方位
 */
function _calcZeroPositiveFromWater(waterAnalysis, doorDirection) {
  if (!waterAnalysis || !waterAnalysis.waterBodies) return 0;
  if (waterAnalysis.waterBodies.length === 0) return 0;
  // 简化：见水 1 处 + 30，多则累加，封顶 80
  return Math.min(80, 30 + waterAnalysis.waterBodies.length * 10);
}

/**
 * V6.0 真实周边评分：基于 POI 数量
 */
function _calcSurroundingScore(roadCount, waterCount, buildCount) {
  var total = roadCount + waterCount + buildCount;
  if (total === 0) return 0;
  if (total >= 20) return 80;
  if (total >= 10) return 65;
  if (total >= 5) return 50;
  return 35;
}

// ==================== 评估流程管理 ====================

/**
 * 评估流程管理器
 * 负责：小区选择 → 手动输入 → 周边分析 → 风水评分 → 报告展示
 */
const EvaluationUI = {
  // 当前正在评估的小区
  current: null,

  /**
   * 初始化：绑定事件监听
   */
  init() {
    // 监听地图标记点击事件（community:selected）
    window.FengShuiApp.events.on('community:selected', (community) => {
      this.selectCommunity(community);
    });

    // 监听列表点击事件（community:select）
    window.FengShuiApp.events.on('community:select', (data) => {
      if (data && data.community) {
        this.selectCommunity(data.community);
      }
    });

    // 绑定返回列表按钮
    const btnBack = document.getElementById('eval-back-btn');
    if (btnBack) {
      btnBack.addEventListener('click', () => this.goBackToList());
    }

    console.log('[EvaluationUI] 初始化完成');
  },

  /**
   * 选择小区 → 地图飞到小区位置，罗盘可分析朝向
   * 关键：先更新 UI，最后执行地图跳转
   * @param {Object} community - 小区数据
   */
  selectCommunity(community) {
    if (!community) return;
    this.current = community;

    // 1. 先更新列表
    window.FengShuiApp.renderCommunityList(AppState.communities);

    // 2. 在地图上高亮选中小区
    window.FengShuiApp.events.emit('evaluation:select', { community: community });

    // 3. 最后执行地图跳转（V5.1 改用 19 看具体楼栋）
    if (community.lng != null && community.lat != null) {
      flyToLocation(community.lng, community.lat, 19);
    }

    // 4. 罗盘移到小区位置
    if (window.FengShuiCompass && window.FengShuiCompass.lockToCommunity) {
      var self = this;
      setTimeout(function() {
        try {
          window.FengShuiCompass.lockToCommunity(self.current);
        } catch (e) {
          console.error('[EvaluationUI] 罗盘定位失败:', e);
        }
      }, 1000);
    }

    console.log('[EvaluationUI] 已选择小区:', community.name);
  },

  /**
   * 执行风水评估
   * 优先使用实时 API 分析，失败时回退到自动评估数据
   */
  async evaluate() {
    if (!this.current) {
      alert('请先在列表或地图上选择一个小区');
      return;
    }

    const btnEvaluate = document.getElementById('btn-evaluate');
    if (btnEvaluate) {
      btnEvaluate.disabled = true;
      btnEvaluate.textContent = '⏳ 评估中...';
    }

    try {
      // 1. 使用默认参数（门朝向由罗盘视觉判断，不再手动输入）
      const doorDirection = null;
      const moveYear = null;
      const zodiac = null;
      const industry = null;
      const familyZodiacRaw = '';

      // 2. 调用周边分析（可能因 API Key 权限不足而失败）
      let surrounding = null;
      try {
        surrounding = await window.SurroundingAnalysis.analyzeCommunity(
          this.current,
          window.FengShuiApp.state.apiKey,
          doorDirection
        );
      } catch (apiErr) {
        console.warn('[EvaluationUI] 周边分析 API 调用失败，将使用自动评估数据:', apiErr.message);
      }

      // 3. V6.4 优先调用后端评估
      var backendResult = await _callBackendEvaluate(this.current, surrounding, AppState.backendBaseUrl);

      if (backendResult) {
        // 后端评估成功 → 使用后端结果
        var result = _convertBackendEvalToFrontend(backendResult, this.current, surrounding);

        // 保存评估结果
        this.current.score = result.totalScore;
        this.current.scoreLevel = result.cssClass || 'default';
        this.current.evaluation = result;
        this.current.evaluated = true;

        if (!window.FengShuiApp.state.evaluations) {
          window.FengShuiApp.state.evaluations = {};
        }
        window.FengShuiApp.state.evaluations[this.current.id || this.current.name] = result;

        // 更新地图标记颜色
        this._updateMarkerColor(result.cssClass);

        // 显示评估报告
        this.showReport(result);

        // 触发评估完成事件
        window.FengShuiApp.events.emit('evaluation:complete', {
          community: this.current,
          result: result
        });
      } else {
        // V6.4 后端不可用 → 回退到前端 FengShuiEngine
        console.log('[EvaluationUI] 后端不可用，使用前端引擎评估:', this.current.name);

        // 3a. 转换 buildingAnalysis 为 determineLayoutType 期望的格式
        const ba = surrounding.buildingAnalysis || {};
        const dragonTiger = ba.dragonTiger || {};
        const layoutInput = {
          leftBuilding: ba.leftBuildings && ba.leftBuildings.length > 0
            ? { height: dragonTiger.leftMaxHeight || 0, distance: ba.leftBuildings[0].distance || 0 }
            : { height: 0, distance: 0 },
          rightBuilding: ba.rightBuildings && ba.rightBuildings.length > 0
            ? { height: dragonTiger.rightMaxHeight || 0, distance: ba.rightBuildings[0].distance || 0 }
            : { height: 0, distance: 0 },
          frontOpen: null,
          backSolid: null,
          targetHeight: 20
        };

        // 3b. 收集 shaQiDetections
        const shaQiDetections = [];
        const rules = window.FengShuiEngine.rules;
        const penaltyMap = {};
        if (rules && rules.scoring && rules.scoring.penalties) {
          rules.scoring.penalties.forEach(p => {
            penaltyMap[p.shaQiId || p.id] = { score: p.score, name: p.name };
          });
        }

        if (surrounding.roadAnalysis && surrounding.roadAnalysis.shaQiDetails) {
          surrounding.roadAnalysis.shaQiDetails.forEach(s => {
            const penaltyInfo = penaltyMap[s.type] || { score: -10, name: s.type };
            shaQiDetections.push({
              type: s.type,
              name: penaltyInfo.name || s.description || '',
              scorePenalty: penaltyInfo.score || -10,
              severity: s.severity || 'medium'
            });
          });
        }

        if (surrounding.waterAnalysis) {
          const wa = surrounding.waterAnalysis;
          if (wa.zeroPositiveCheck && wa.zeroPositiveCheck.positiveGodWater) {
            shaQiDetections.push({
              type: 'zeroPositiveReverse',
              name: '正神方见水（散气）',
              scorePenalty: -10,
              severity: 'high'
            });
          }
        }

        if (dragonTiger.hasBaiHuGuoTang) {
          shaQiDetections.push({
            type: 'baiHuGuoTang',
            name: '白虎过堂',
            scorePenalty: -5,
            severity: 'medium'
          });
        }

        const evalData = {
          houseInfo: {
            name: this.current.name,
            address: this.current.address || '',
            lng: this.current.lng,
            lat: this.current.lat
          },
          doorDirection: doorDirection,
          zeroPositiveCheck: window.FengShuiEngine.checkZeroPositive(doorDirection),
          layoutType: window.FengShuiEngine.determineLayoutType(layoutInput),
          shaQiDetections: shaQiDetections,
          bonuses: []
        };

        // 4. 计算加分项
        if (doorDirection && evalData.zeroPositiveCheck && evalData.zeroPositiveCheck.type === 'zeroGod') {
          evalData.bonuses.push({ id: 'chengMenJue', name: '城门诀符合', score: 5 });
        }
        if (surrounding.waterAnalysis && surrounding.waterAnalysis.zeroPositiveCheck
            && surrounding.waterAnalysis.zeroPositiveCheck.zeroGodWater) {
          evalData.bonuses.push({ id: 'zeroGodWater', name: '零神方见水（旺财）', score: 10 });
        }
        if (moveYear) {
          evalData.bonuses.push({ id: 'taiSuiYear', name: '太岁法（入住年份）', score: 5 });
        }
        if (zodiac) {
          evalData.bonuses.push({ id: 'taiSuiZodiac', name: '太岁法（生肖）', score: 10 });
        }
        if (industry) {
          evalData.bonuses.push({ id: 'industryMatch', name: '行业气匹配', score: 5 });
        }
        const familyZodiac = familyZodiacRaw.split(',').map(s => s.trim()).filter(Boolean);
        familyZodiac.forEach(member => {
          evalData.bonuses.push({ id: 'zodiacMatch', name: '生肖匹配（' + member + '）', score: 5 });
        });

        // 5. 调用前端风水引擎评分
        const result = window.FengShuiEngine.evaluateHouse(evalData);

        // 6. 生成评估摘要
        result.summary = window.FengShuiEngine.generateSummary(result);

        // 7. 保存评估结果
        this.current.score = result.totalScore;
        this.current.scoreLevel = result.cssClass || 'default';
        this.current.evaluation = result;
        this.current.evaluated = true;

        if (!window.FengShuiApp.state.evaluations) {
          window.FengShuiApp.state.evaluations = {};
        }
        window.FengShuiApp.state.evaluations[this.current.id || this.current.name] = result;

        // 8. 更新地图标记颜色
        this._updateMarkerColor(result.cssClass);

        // 9. 显示评估报告
        this.showReport(result);

        // 10. 触发评估完成事件
        window.FengShuiApp.events.emit('evaluation:complete', {
          community: this.current,
          result: result
        });
      }

    } catch (err) {
      console.error('[EvaluationUI] 评估失败，回退到自动评估:', err);
      this._showAutoEvalReport();
    } finally {
      if (btnEvaluate) {
        btnEvaluate.disabled = false;
        btnEvaluate.textContent = '🔮 开始风水评估';
      }
    }
  },

  /**
   * 使用自动评估数据显示报告（API 不可用时的回退方案）
   */
  _showAutoEvalReport() {
    const community = this.current;
    if (!community) return;

    // 确保有自动评估数据
    const existingEval = getCommunityEvaluation(community);
    let result;
    if (existingEval) {
      result = existingEval;
    } else {
      // 即时生成一个基础评估
      result = {
        totalScore: 65,
        baseScore: 65,
        totalBonuses: 0,
        totalPenalties: 0,
        bonuses: [],
        penalties: [],
        level: 'API 数据不可用，显示基础评分',
        color: 'yellow',
        cssClass: 'neutral',
        breakdown: '',
        summary: '周边环境数据暂不可用（API Key 可能未开通 Web 服务权限）。请实地考察确认门朝向、周边道路、水体等环境因素。',
        layoutType: { type: 'unknown', name: '待实地确认', baseScore: 65, description: '地图数据不足以判断动气局类型' },
        zeroPositiveCheck: { type: 'neutral', trigram: '--', direction: '--' },
        houseInfo: {
          name: community.name,
          address: community.address || '',
          lng: community.lng,
          lat: community.lat
        },
        evaluatedAt: new Date().toISOString(),
        isFallback: true
      };
    }

    // 保存到 community 对象
    community.score = result.totalScore;
    community.scoreLevel = result.cssClass || 'neutral';
    community.evaluation = result;
    community.evaluated = true;

    if (!window.FengShuiApp.state.evaluations) {
      window.FengShuiApp.state.evaluations = {};
    }
    window.FengShuiApp.state.evaluations[community.id || community.name] = result;

    // 更新标记颜色
    this._updateMarkerColor(result.cssClass || 'neutral');

    // 显示报告
    this.showReport(result);

    window.FengShuiApp.events.emit('evaluation:complete', {
      community: community,
      result: result
    });
  },

  /**
   * 更新地图上对应小区的标记颜色
   * @param {string} cssClass - 评分等级 cssClass
   */
  _updateMarkerColor(cssClass) {
    if (!window.MapSearch || !window.MapSearch.updateMarkerColor) return;
    if (!this.current) return;

    const markers = window.MapSearch.markers || [];
    const targetLng = this.current.lng;
    const targetLat = this.current.lat;

    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i];
      try {
        const pos = marker.getPosition();
        if (pos && Math.abs(pos.lng - targetLng) < 0.0001 && Math.abs(pos.lat - targetLat) < 0.0001) {
          window.MapSearch.updateMarkerColor(marker, cssClass || 'default');
          break;
        }
      } catch (e) {
        // 跳过无法获取位置的标记
      }
    }
  },

  /**
   * 显示评估报告
   * @param {Object} result - 评估结果
   */
  showReport(result) {
    document.getElementById('evaluation-section').classList.remove('hidden');

    const content = document.getElementById('evaluation-content');
    if (!content) return;

    const levelColor = result.color || '#94a3b8';

    // 生成评分明细行
    let bonusRows = '';
    if (result.bonuses && result.bonuses.length > 0) {
      bonusRows = result.bonuses.map(b =>
        '<tr><td>+ ' + escapeHtml(b.name) + '</td><td class="score-value score-positive">+' + b.score + '</td></tr>'
      ).join('');
    }

    let penaltyRows = '';
    if (result.penalties && result.penalties.length > 0) {
      penaltyRows = result.penalties.map(p =>
        '<tr><td>- ' + escapeHtml(p.name) + '</td><td class="score-value score-negative">' + (p.penalty || p.score || 0) + '</td></tr>'
      ).join('');
    }

    content.innerHTML =
      '<div class="eval-score-display" style="text-align:center; padding: 20px;">' +
        '<div class="eval-score-circle" style="' +
          'width: 120px; height: 120px; border-radius: 50%;' +
          'background: conic-gradient(' +
            (levelColor === 'green' ? '#16a34a' : levelColor === 'lightgreen' ? '#22c55e' : levelColor === 'yellow' ? '#eab308' : '#dc2626') +
            ' ' + result.totalScore + '%, #e5e7eb ' + result.totalScore + '%);' +
          'display: flex; align-items: center; justify-content: center; margin: 0 auto 10px;">' +
          '<div style="width: 100px; height: 100px; border-radius: 50%; background: white; display: flex; align-items: center; justify-content: center; flex-direction: column;">' +
            '<span style="font-size: 32px; font-weight: bold; color: #1f2937;">' + result.totalScore + '</span>' +
            '<span style="font-size: 12px; color: #6b7280;">分</span>' +
          '</div>' +
        '</div>' +
        '<div class="eval-level-badge" style="' +
          'display: inline-block; padding: 4px 16px; border-radius: 20px;' +
          'background: ' + (levelColor === 'green' ? '#dcfce7' : levelColor === 'lightgreen' ? '#f0fdf4' : levelColor === 'yellow' ? '#fefce8' : '#fef2f2') + ';' +
          'color: ' + (levelColor === 'green' ? '#166534' : levelColor === 'lightgreen' ? '#15803d' : levelColor === 'yellow' ? '#a16207' : '#991b1b') + ';' +
          'font-weight: bold;">' + escapeHtml(result.level) + '</span>' +
      '</div>' +
      '<div class="eval-breakdown">' +
        '<h4>📋 评分明细</h4>' +
        '<table class="eval-table">' +
          '<tr><td>基础分</td><td class="score-value">' + result.baseScore + '</td></tr>' +
          bonusRows +
          penaltyRows +
        '</table>' +
      '</div>' +
      '<div class="eval-summary">' +
        '<h4>💡 综合评价</h4>' +
        '<p>' + escapeHtml(result.summary || result.breakdown || '暂无评价') + '</p>' +
      '</div>' +
      '<div class="eval-actions" style="display: flex; gap: 8px; margin-top: 16px;">' +
        '<button id="btn-checklist" class="btn btn-primary" style="flex:1;">📝 生成现场验证清单</button>' +
        '<button id="btn-save-eval" class="btn btn-secondary" style="flex:1;">💾 保存评估</button>' +
      '</div>';

    // 绑定清单按钮
    const btnChecklist = document.getElementById('btn-checklist');
    if (btnChecklist) {
      btnChecklist.addEventListener('click', () => {
        window.FengShuiApp.events.emit('checklist:generate', {
          community: this.current,
          evaluation: result
        });
      });
    }

    // 绑定保存按钮
    const btnSave = document.getElementById('btn-save-eval');
    if (btnSave) {
      btnSave.addEventListener('click', () => {
        this.saveToHistory(result);
      });
    }
  },

  /**
   * 保存评估到历史记录
   * @param {Object} result - 评估结果
   */
  saveToHistory(result) {
    const history = storageGet('history_json');
    let historyArr = [];
    try {
      historyArr = history ? JSON.parse(history) : [];
    } catch (e) {
      historyArr = [];
    }

    historyArr.push({
      community: {
        id: this.current.id,
        name: this.current.name,
        address: this.current.address,
        lng: this.current.lng,
        lat: this.current.lat
      },
      evaluation: {
        totalScore: result.totalScore,
        baseScore: result.baseScore,
        level: result.level,
        color: result.color,
        bonuses: result.bonuses,
        penalties: result.penalties,
        summary: result.summary
      },
      timestamp: new Date().toISOString()
    });

    storageSet('history_json', JSON.stringify(historyArr));
    alert('✅ 评估已保存到历史记录');
  },

  /**
   * 返回小区列表（取消选中）
   */
  goBackToList() {
    this.current = null;
    AppState.selectedCommunity = null;
    window.FengShuiApp.renderCommunityList(window.FengShuiApp.state.communities);
  }
};

// ==================== 评估报告面板 ====================

/**
 * 显示评估报告
 * @param {Object} community - 小区数据
 * @param {Object} evaluation - 评估结果
 */
function showReport(community, evaluation) {
  const panel = document.getElementById('report-panel');
  const title = document.getElementById('report-title');
  const content = document.getElementById('report-content');
  if (!panel || !content) return;

  const score = evaluation.totalScore || evaluation.score || 0;
  const scoreClass = getScoreClass(score);

  title.textContent = (community.name || '小区') + ' - 风水评估报告';

  // 构建报告内容
  let html = `
    <div class="report-score-row">
      <span class="report-score-big ${scoreClass}">${score}</span>
      <div>
        <div class="report-score-label">综合风水评分</div>
        <div class="report-score-label">${getScoreLabel(score)}</div>
      </div>
    </div>`;

  // 各维度评分
  if (evaluation.details) {
    html += `<div class="report-section">
      <h4>📊 各维度评分</h4>`;
    Object.entries(evaluation.details).forEach(([key, val]) => {
      html += `<div class="report-detail-item">
        <span class="report-detail-label">${escapeHtml(key)}</span>
        <span class="report-detail-value">${val} 分</span>
      </div>`;
    });
    html += `</div>`;
  }

  // 优缺点
  if (evaluation.pros || evaluation.cons) {
    html += `<div class="report-section">
      <h4>📋 分析总结</h4>
      <div class="report-pros-cons">`;

    if (evaluation.pros && evaluation.pros.length > 0) {
      html += `<div class="report-pros">
        <h5>✅ 优势</h5>
        <ul>${evaluation.pros.map(p => '<li>' + escapeHtml(p) + '</li>').join('')}</ul>
      </div>`;
    }

    if (evaluation.cons && evaluation.cons.length > 0) {
      html += `<div class="report-cons">
        <h5>⚠️ 注意</h5>
        <ul>${evaluation.cons.map(c => '<li>' + escapeHtml(c) + '</li>').join('')}</ul>
      </div>`;
    }

    html += `</div></div>`;
  }

  // 综合评价
  if (evaluation.summary) {
    html += `<div class="report-section">
      <h4>💬 综合评价</h4>
      <p style="font-size:13px;line-height:1.6;color:var(--color-text-secondary);">${escapeHtml(evaluation.summary)}</p>
    </div>`;
  }

  content.innerHTML = html;
  panel.classList.remove('report-panel--hidden');
}

/**
 * 获取评分等级标签
 * @param {number} score
 * @returns {string}
 */
function getScoreLabel(score) {
  if (score >= 80) return '风水极佳，强烈推荐';
  if (score >= 65) return '风水良好，值得考虑';
  if (score >= 50) return '风水一般，可作备选';
  return '风水欠佳，建议谨慎';
}

/**
 * 隐藏评估报告
 */
function hideReport() {
  const panel = document.getElementById('report-panel');
  if (panel) panel.classList.add('report-panel--hidden');
}

/**
 * 初始化报告面板关闭按钮
 */
function initReportPanel() {
  const closeBtn = document.getElementById('report-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', hideReport);
  }
}

// ==================== 应用初始化 ====================

/** 防止重复初始化 */
let _appInitialized = false;

/**
 * 应用初始化入口
 */
async function initApp() {
  // 使用 window 级别全局锁，防止多个版本同时初始化
  if (window._FengShuiAppInitDone) {
    console.log('[App] 应用已由其他版本初始化，跳过');
    return;
  }
  window._FengShuiAppInitDone = true;

  console.log('[App] 风水找房应用初始化...');

  // 显示版本号
  var verEl = document.getElementById('footer-version');
  if (verEl) verEl.textContent = 'ver: ' + window._FengShuiAppVersion;

  // 初始化折叠面板
  initCollapsible();

  // 绑定"去配置 API Key"按钮（地图加载失败占位提示中的按钮）
  var placeholderBtn = document.getElementById('map-placeholder-btn');
  if (placeholderBtn) {
    placeholderBtn.addEventListener('click', function() {
      _expandApiKeySection();
      // 滚动到 API Key 配置区
      var sectionEl = document.getElementById('api-key-section');
      if (sectionEl) {
        try { sectionEl.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch(e) {}
      }
      // 聚焦输入框
      var inputEl = document.getElementById('api-key-input');
      if (inputEl) {
        try { inputEl.focus(); } catch(e) {}
      }
    });
  }

  // 初始化风水引擎（加载规则数据）
  if (window.FengShuiEngine && window.FengShuiEngine.init) {
    try {
      await window.FengShuiEngine.init();
    } catch (err) {
      console.warn('[App] 风水引擎初始化失败:', err.message);
    }
  }

  // 初始化 API Key 配置区
  initApiKeySection();

  // 初始化帮助按钮事件
  initHelpButton();

  // 初始化筛选条件
  initFilters();

  // 初始化快速定位搜索
  initQuickSearch();

  // 监听筛选条件变化，自动刷新列表
  EventBus.on('filter:change', () => {
    renderCommunityList(AppState.communities);
  });

  // 监听清除全部 → 也清除搜索圆
  EventBus.on('clear:all', () => {
    clearSearchCircle();
  });

  // 监听半径搜索请求（转发给 MapSearch）
  EventBus.on('search:radius', (data) => {
    if (window.MapSearch && window.MapSearch.searchByRadius) {
      window.MapSearch.searchByRadius(data.center, data.radiusKm);
    }
  });

  // 初始化评估报告面板
  initReportPanel();

  // 帮助关闭按钮
  document.getElementById('help-close-btn').addEventListener('click', () => {
    document.getElementById('help-section').classList.add('hidden');
    document.getElementById('community-section').classList.remove('hidden');
  });

  // 初始化评估流程管理器
  EvaluationUI.init();

  // 初始化收藏夹
  if (window.FavoritesUI && window.FavoritesUI.init) {
    window.FavoritesUI.init();
  }

  // 自动加载 Key（优先使用已保存的，否则使用默认 Key）
  const savedKey = storageGet('apiKey', '');
  const keyToUse = savedKey || DEFAULT_API_KEY;

  if (keyToUse) {
    console.log('[App] 自动加载地图...');
    loadMap(keyToUse).catch(err => {
      console.warn('[App] 自动加载地图失败，等待用户手动输入 Key:', err.message);
    });
  } else {
    // 没有可用的 API Key，显示占位提示
    console.log('[App] 未检测到 API Key，等待用户输入');
    updateMapAreaState('no-key');
    updateHeaderStatus('disconnected', '请先配置 API Key');
  }

  console.log('[App] 初始化完成');
}

// ==================== 全局 API 导出 ====================

/**
 * 全局风水找房应用对象
 * 供其他模块（map-search.js, fengshui-engine.js 等）通过 window.FengShuiApp 访问
 */
window.FengShuiApp = {
  // 状态
  state: AppState,

  // 事件总线
  events: EventBus,

  // 核心方法
  init: initApp,
  loadMap: loadMap,

  // 小区列表
  renderCommunityList: renderCommunityList,
  selectCommunity: function(index) {
    const community = AppState.communities[index];
    if (!community) return;
    AppState.selectedCommunity = community;
    renderCommunityList(AppState.communities);
    EventBus.emit('community:select', { community: community, index: index });
  },

  /**
   * 通过唯一标识（name|lng|lat）选择小区，解决筛选后 index 错位问题
   * 关键：先更新 UI，最后执行地图跳转（避免 DOM 操作干扰地图渲染）
   * V6.0 BUG-01: 用 CoordGuard.parseCommunityKey 统一解析 + 校验
   */
  selectCommunityByKey: function(commKey) {
    var parsed = window.CoordGuard ? window.CoordGuard.parseCommunityKey(commKey) : null;
    if (!parsed || !parsed.valid) {
      console.error('[selectCommunityByKey] ❌ commKey 解析失败: ' + commKey);
      showToast('小区标识无效，无法跳转', 'error', 3000);
      return;
    }
    var name = parsed.name;
    var community = AppState.communities.find(function(c) {
      return c.name === name;
    });
    if (!community) {
      console.warn('[selectCommunityByKey] 未找到小区:', name);
      showToast('未找到该小区数据', 'warning', 3000);
      return;
    }

    // V6.0 BUG-01: 优先用 community.lng/lat（数据源），回退到 commKey 解析的 lng/lat
    var clng = (community.lng != null && isFinite(Number(community.lng))) ? Number(community.lng) : parsed.lng;
    var clat = (community.lat != null && isFinite(Number(community.lat))) ? Number(community.lat) : parsed.lat;
    if (!window.CoordGuard.isValidLngLat(clng, clat)) {
      console.error('[selectCommunityByKey] ❌ 小区坐标无效: name=' + name + ' lng=' + clng + ' lat=' + clat);
      showToast('该小区坐标数据无效', 'error', 3000);
      return;
    }

    console.log('[selectCommunityByKey] 选中小区:', community.name, '坐标:', clng, clat);

    var index = AppState.communities.indexOf(community);
    AppState.selectedCommunity = community;

    // 1. 先更新列表（DOM 操作在地图跳转之前完成，避免干扰）
    renderCommunityList(AppState.communities);

    // 2. 发布选中事件
    EventBus.emit('community:highlight', { community: community, index: index });

    // 3. 显示 Toast（提示开始跳转）
    showToast('正在跳转到「' + community.name.slice(0, 15) + '」...', 'info', 1500);

    // 4. 最后执行地图跳转（两段式动画：先跳到小区中心 zoom=15，再放大到 zoom=19）
    flyToLocation(clng, clat, 19);

    // 5. 罗盘定位（延迟等地图动画完成）
    if (window.FengShuiCompass && window.FengShuiCompass.lockToCommunity) {
      var comm = community;
      setTimeout(function() {
        try {
          window.FengShuiCompass.lockToCommunity(comm);
        } catch (e) {
          console.error('[selectCommunityByKey] 罗盘定位失败:', e);
        }
      }, 1500);
    }
  },

  /**
   * 通过唯一标识切换收藏
   */
  toggleFavoriteByKey: function(commKey) {
    const decoded = decodeURIComponent(commKey);
    const parts = decoded.split('|');
    const name = parts[0];
    const lng = parseFloat(parts[1]);
    const lat = parseFloat(parts[2]);
    const community = AppState.communities.find(function(c) {
      return c.name === name && Math.abs((c.lng || 0) - lng) < 0.0001 && Math.abs((c.lat || 0) - lat) < 0.0001;
    });
    if (community && window.FavoritesUI && window.FavoritesUI.toggleFavorite) {
      window.FavoritesUI.toggleFavorite(community);
    }
  },

  // 评估报告
  showReport: showReport,
  hideReport: hideReport,

  // 评估流程
  EvaluationUI: EvaluationUI,
  FavoritesUI: window.FavoritesUI,
  FavoritesManager: window.FavoritesManager,
  evaluateHouse: function() {
    return EvaluationUI.evaluate();
  },

  // 工具
  getScoreClass: getScoreClass,
  getScoreLabel: getScoreLabel,
  escapeHtml: escapeHtml,

  // 状态更新
  updateHeaderStatus: updateHeaderStatus,
  updateFooter: updateFooter,

  // 存储
  storageGet: storageGet,
  storageSet: storageSet,

  // Toast 通知
  showToast: showToast,

  /**
   * 诊断：检查地图和跳转状态（在浏览器控制台调用）
   * 用法：FengShuiApp.diagnose() 或 FengShuiApp.diagnose(113.938, 22.518)
   */
  diagnose: function(testLng, testLat) {
    var map = AppState.map;
    console.log('========== 诊断报告 ==========');
    console.log('1. 地图实例:', map ? '存在' : '不存在');
    if (!map) {
      console.log('   → 地图未加载，请先在左侧输入 API Key 或使用默认 Key');
      return;
    }
    var c = map.getCenter();
    var z = map.getZoom();
    var p = map.getPitch();
    var r = map.getRotation();
    console.log('2. 地图状态:');
    console.log('   center =', c.lng.toFixed(4) + ',', c.lat.toFixed(4));
    console.log('   zoom   =', z);
    console.log('   pitch  =', p, '(>0 表示 3D 模式)');
    console.log('   rotation =', r);
    console.log('   size   =', map.getSize().width + 'x' + map.getSize().height);
    console.log('3. 容器状态:');
    var container = document.getElementById('map-container');
    console.log('   DOM 存在:', container ? '是' : '否');
    if (container) {
      console.log('   尺寸:', container.clientWidth + 'x' + container.clientHeight);
      var rect = container.getBoundingClientRect();
      console.log('   位置: left=' + rect.left + ' top=' + rect.top);
    }
    console.log('4. 选中状态:');
    console.log('   selectedCommunity:', AppState.selectedCommunity ? AppState.selectedCommunity.name : '无');
    console.log('   communities 数量:', AppState.communities.length);
    if (testLng != null && testLat != null) {
      console.log('5. 测试跳转 (' + testLng + ', ' + testLat + ') ...');
      flyToLocation(testLng, testLat, 19);
      setTimeout(function() {
        var c2 = map.getCenter();
        var z2 = map.getZoom();
        console.log('   跳转后 center =', c2.lng.toFixed(4) + ',', c2.lat.toFixed(4));
        console.log('   跳转后 zoom   =', z2);
        console.log('   偏差(米) =', Math.sqrt(
          Math.pow((c2.lng - testLng) * 111000 * Math.cos(testLat * Math.PI / 180), 2) +
          Math.pow((c2.lat - testLat) * 111000, 2)
        ).toFixed(0));
      }, 2000);
    }
    console.log('==============================');
  }
};

console.log('[App] window.FengShuiApp 已就绪 v' + window._FengShuiAppVersion);