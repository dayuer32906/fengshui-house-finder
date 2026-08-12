/**
 * 风水找房 - 地图圈选搜索模块
 * 基于高德地图 JS API 2.0，实现多边形圈选、区域内小区搜索、地图标记
 * 版本：V1.0
 *
 * 依赖：window.FengShuiApp（AppState + EventBus）、AMap 2.0
 * 对外暴露：window.MapSearch
 */

// 深圳市南山区星海名城周边3km范围内的真实住宅小区（演示数据）
var demoCommunities = [
  { name: '星海名城', address: '深圳市南山区前海路3101号', lng: 113.915, lat: 22.525, type: '住宅小区' },
  { name: '鼎太风华', address: '深圳市南山区前海路1088号', lng: 113.908, lat: 22.518, type: '住宅小区' },
  { name: '诺德假日花园', address: '深圳市南山区沿湖路45号', lng: 113.920, lat: 22.520, type: '住宅小区' },
  { name: '阳光棕榈园', address: '深圳市南山区学府路2088号', lng: 113.910, lat: 22.530, type: '住宅小区' },
  { name: '绿海名都', address: '深圳市南山区前海路333号', lng: 113.912, lat: 22.522, type: '住宅小区' },
  { name: '中海阳光玫瑰园', address: '深圳市南山区月亮湾大道3008号', lng: 113.905, lat: 22.515, type: '住宅小区' },
  { name: '前海花园', address: '深圳市南山区桃园路288号', lng: 113.918, lat: 22.532, type: '住宅小区' },
  { name: '港湾丽都', address: '深圳市南山区前海路555号', lng: 113.913, lat: 22.528, type: '住宅小区' },
  { name: '新德家园', address: '深圳市南山区学府路1688号', lng: 113.920, lat: 22.528, type: '住宅小区' },
  { name: '椰风海岸', address: '深圳市南山区桃园路518号', lng: 113.908, lat: 22.535, type: '住宅小区' },
  { name: '南山花园', address: '深圳市南山区前海路688号', lng: 113.922, lat: 22.522, type: '住宅小区' },
  { name: '月亮湾花园', address: '深圳市南山区月亮湾大道1688号', lng: 113.900, lat: 22.510, type: '住宅小区' },
  { name: '荔湾太子苑', address: '深圳市南山区荔湾路188号', lng: 113.925, lat: 22.518, type: '住宅小区' },
  { name: '山海翠庐', address: '深圳市南山区沿山路16号', lng: 113.930, lat: 22.520, type: '住宅小区' },
  { name: '城市山林', address: '深圳市南山区东滨路339号', lng: 113.926, lat: 22.512, type: '住宅小区' },
  { name: '悠然天地', address: '深圳市南山区桃园路688号', lng: 113.915, lat: 22.538, type: '住宅小区' },
  { name: '荔林春晓', address: '深圳市南山区学府路1088号', lng: 113.912, lat: 22.536, type: '住宅小区' },
  { name: '缤纷假日', address: '深圳市南山区南新路1088号', lng: 113.922, lat: 22.530, type: '住宅小区' },
  { name: '鸿瑞花园', address: '深圳市南山区南光路168号', lng: 113.928, lat: 22.525, type: '住宅小区' },
  { name: '现代城华庭', address: '深圳市南山区创业路88号', lng: 113.930, lat: 22.520, type: '住宅小区' },
  { name: '海岸时代公寓', address: '深圳市南山区海岸城商圈', lng: 113.938, lat: 22.518, type: '住宅小区' },
  { name: '海岸时代公寓西座', address: '深圳市南山区海岸城商圈西座', lng: 113.937, lat: 22.518, type: '住宅小区' },
];

const MapSearch = {
  // ==================== 内部状态 ====================
  mouseTool: null,          // 鼠标绘制工具（引用 AppState.mouseTool）
  polygon: null,            // 当前绘制的多边形
  polygonEditor: null,      // 多边形编辑器
  isDrawing: false,         // 是否处于绘制模式
  drawnPoints: [],          // 已绘制顶点坐标（用于调试/展示）
  markers: [],              // 地图上的小区标记列表
  _drawCompleteHandler: null, // 绘制完成事件回调引用（用于解除绑定）

  // ==================== 初始化 ====================

  /**
   * 初始化地图搜索模块
   * 绑定事件监听、准备绘制工具
   * @param {AMap.Map} map - 高德地图实例
   */
  init(map) {
    if (!map) {
      console.error('[MapSearch] 初始化失败：缺少地图实例');
      return;
    }

    // 获取已经在 app.js 中创建好的 MouseTool
    this.mouseTool = window.FengShuiApp.state.mouseTool;
    if (!this.mouseTool) {
      console.warn('[MapSearch] MouseTool 尚未就绪，等待地图完全加载...');
      // 延迟重试（地图就绪后 mouseTool 才可用）
      window.FengShuiApp.events.on('map:ready', () => {
        this.mouseTool = window.FengShuiApp.state.mouseTool;
        console.log('[MapSearch] MouseTool 已就绪');
      });
    }

    // 订阅应用事件
    this._subscribeEvents();

    // 绑定地图交互事件
    this.bindMapEvents(map);

    console.log('[MapSearch] 初始化完成');
  },

  // ==================== 事件订阅 ====================

  /**
   * 订阅来自 App 的事件通知
   * @private
   */
  _subscribeEvents() {
    const events = window.FengShuiApp.events;

    // 圈选按钮点击 → 开始绘制
    events.on('draw:start', () => {
      this.startDraw();
    });

    // 清除按钮点击 → 清除所有
    events.on('clear:all', () => {
      this.clearDraw();
    });

    // 搜索按钮点击 → 执行搜索
    events.on('search:start', (data) => {
      const polygonPath = this.getPolygonPath();
      if (!polygonPath || polygonPath.length < 3) {
        this._showError('请先在地图上圈选一个区域（至少3个顶点）');
        return;
      }
      this.searchCommunities(polygonPath);
    });

    // 筛选条件变化 → 更新标记颜色
    events.on('filter:change', () => {
      this._refreshMarkerColors();
    });
  },

  // ==================== 圈选绘制 ====================

  /**
   * 开始圈选模式
   * 使用 AMap.MouseTool 的 polygon 模式，在地图上绘制多边形
   */
  startDraw() {
    const map = window.FengShuiApp.state.map;
    if (!map) {
      this._showError('地图尚未加载，请先配置 API Key');
      return;
    }

    // 确保 MouseTool 可用
    if (!this.mouseTool) {
      this.mouseTool = new AMap.MouseTool(map);
      window.FengShuiApp.state.mouseTool = this.mouseTool;
    }

    // 先清除旧圈选
    this.clearDraw();

    // 进入绘制状态
    this.isDrawing = true;
    this._updateDrawStatus('在地图上点击绘制多边形，双击完成');

    // 设置绘制模式为多边形
    this.mouseTool.polygon({
      strokeColor: '#2563eb',       // 蓝色边框
      strokeWeight: 2,
      strokeOpacity: 0.8,
      fillColor: '#2563eb',          // 蓝色填充
      fillOpacity: 0.15,
      strokeStyle: 'solid',
      strokeDasharray: [0, 0]
    });

    // 注册绘制完成回调（先解绑旧的，防止重复绑定）
    this.mouseTool.off('draw', this._drawCompleteHandler);
    this._drawCompleteHandler = (event) => {
      this._onPolygonCreated(event.obj);
    };
    this.mouseTool.on('draw', this._drawCompleteHandler);

    console.log('[MapSearch] 圈选模式已启动');
  },

  /**
   * 多边形绘制完成回调
   * @param {AMap.Polygon} polygon - 绘制完成的多边形对象
   * @private
   */
  _onPolygonCreated(polygon) {
    // 保存多边形引用
    this.polygon = polygon;
    this.drawnPoints = polygon.getPath().map(p => [p.lng, p.lat]);

    // 同步到全局状态
    window.FengShuiApp.state.selectedPolygon = polygon;

    // 关闭绘制工具
    this.mouseTool.close(false);
    this.isDrawing = false;

    // 更新状态提示
    this._updateDrawStatus('圈选完成，点击「搜索小区」开始查找');

    // 启用多边形编辑（允许拖拽调整顶点）
    this._enablePolygonEditor();

    // 监听多边形编辑完成 → 更新路径
    polygon.on('adjust', () => {
      this.drawnPoints = polygon.getPath().map(p => [p.lng, p.lat]);
    });

    // 发布圈选完成事件
    window.FengShuiApp.events.emit('polygon:created', {
      polygon: polygon,
      path: this.drawnPoints
    });

    console.log('[MapSearch] 多边形绘制完成，顶点数:', this.drawnPoints.length);
  },

  /**
   * 启用多边形编辑器（允许拖拽调整顶点）
   * @private
   */
  _enablePolygonEditor() {
    const map = window.FengShuiApp.state.map;
    if (!this.polygon || !map) return;

    // 如果已有编辑器，先关闭
    if (this.polygonEditor) {
      this.polygonEditor.close();
    }

    this.polygonEditor = new AMap.PolygonEditor(map, this.polygon);
    this.polygonEditor.open();
  },

  /**
   * 停止圈选模式（不清除已绘制内容）
   */
  stopDraw() {
    if (this.mouseTool) {
      this.mouseTool.close(false);
    }
    this.isDrawing = false;
    this._updateDrawStatus('');
    console.log('[MapSearch] 圈选模式已停止');
  },

  /**
   * 清除所有圈选、标记和搜索结果
   */
  clearDraw() {
    const map = window.FengShuiApp.state.map;

    // 关闭绘制工具
    if (this.mouseTool) {
      this.mouseTool.close(false);
    }
    this.isDrawing = false;

    // 关闭多边形编辑器
    if (this.polygonEditor) {
      this.polygonEditor.close();
      this.polygonEditor = null;
    }

    // 移除多边形
    if (this.polygon && map) {
      map.remove(this.polygon);
      this.polygon = null;
    }
    this.drawnPoints = [];

    // 清除标记
    this.clearMarkers();

    // 清除全局状态
    window.FengShuiApp.state.selectedPolygon = null;
    window.FengShuiApp.state.communities = [];
    window.FengShuiApp.state.selectedCommunity = null;

    // 清除搜索圆
    if (window.FengShuiApp.state.searchCircle && map) {
      map.remove(window.FengShuiApp.state.searchCircle);
      window.FengShuiApp.state.searchCircle = null;
    }
    window.FengShuiApp.state.searchCenter = null;

    // 更新 UI
    this._updateDrawStatus('');
    window.FengShuiApp.renderCommunityList([]);

    // 发布清除事件
    window.FengShuiApp.events.emit('draw:cleared', {});

    console.log('[MapSearch] 已清除所有圈选和搜索结果');
  },

  /**
   * 获取当前多边形的顶点坐标数组
   * @returns {Array<[number, number]>|null} 顶点坐标数组 [[lng, lat], ...]，无多边形时返回 null
   */
  getPolygonPath() {
    if (this.polygon) {
      return this.polygon.getPath().map(p => [p.lng, p.lat]);
    }
    if (this.drawnPoints.length > 0) {
      return this.drawnPoints;
    }
    return null;
  },

  // ==================== 小区搜索 ====================

  /**
   * 在圈选区域内搜索住宅小区
   * 优先使用 PlaceSearch 插件（JS API），失败时回退到 Web API 多边形搜索
   * @param {Array<[number, number]>} polygonPath - 多边形顶点坐标
   */
  async searchCommunities(polygonPath) {
    const apiKey = window.FengShuiApp.state.apiKey;
    if (!apiKey) {
      this._showError('缺少 API Key，无法搜索');
      return;
    }

    if (!polygonPath || polygonPath.length < 3) {
      this._showError('圈选区域无效（至少需要3个顶点）');
      return;
    }

    // 显示加载状态
    this._showLoading(true);
    this._updateDrawStatus('正在搜索圈选区域内的小区...');

    let allPois = [];

    try {
      // 主方案：PlaceSearch 插件（JS API，浏览器端可用，无 CORS 问题）
      console.log('[MapSearch] 尝试 PlaceSearch 插件搜索...');
      allPois = await this._searchViaPlaceSearch(polygonPath);
      console.log('[MapSearch] PlaceSearch 成功，找到', allPois.length, '个POI');
    } catch (psErr) {
      console.warn('[MapSearch] PlaceSearch 搜索失败，尝试 Web API 回退:', psErr.message);
      if (window.FengShuiApp && window.FengShuiApp.showToast) {
        window.FengShuiApp.showToast('JS API 搜索失败，尝试 Web API...', 'warning', 2000);
      }

      try {
        // 备选方案：Web API 多边形搜索（需 JS API Key 已开通 Web 服务权限）
        console.log('[MapSearch] 尝试 Web API 搜索...');
        allPois = await this._searchViaWebAPI(polygonPath, apiKey);
        console.log('[MapSearch] Web API 成功，找到', allPois.length, '个POI');
      } catch (webApiErr) {
        console.error('[MapSearch] Web API 也失败了:', webApiErr.message);
        // 快速判断：如果是 Key 权限问题，直接跳过 Web API 到演示数据
        var isKeyIssue = (webApiErr.message || '').indexOf('USERKEY_PLAT_NOMATCH') >= 0
                      || (webApiErr.message || '').indexOf('INVALID_USER_KEY') >= 0
                      || (webApiErr.message || '').indexOf('SERVICE_NOT_AVAILABLE') >= 0;
        if (isKeyIssue) {
          console.warn('[MapSearch] 检测到 Key 权限不足（JS API Key 不支持 Web 服务），跳过 Web API 回退');
        }
        if (window.FengShuiApp && window.FengShuiApp.showToast) {
          window.FengShuiApp.showToast(isKeyIssue ? 'Web API 不可用（Key 权限不足），使用本地演示数据...' : 'Web API 搜索也失败，使用本地演示数据...', 'warning', 2000);
        }
        // 最终回退：使用演示数据
        allPois = this._getDemoData(polygonPath);
        if (allPois.length === 0) {
          this._showError('搜索失败：三种搜索方式均未找到结果。\n可能原因：1) API Key 未开通Web服务权限 2) 圈选区域内无住宅小区 3) 网络连接异常\n建议：尝试扩大圈选范围，或检查API Key配置');
          this._showLoading(false);
          return;
        }
        console.warn('[MapSearch] 使用演示数据模式，找到', allPois.length, '个小区');
        if (window.FengShuiApp && window.FengShuiApp.showToast) {
          window.FengShuiApp.showToast('当前使用本地演示数据（仅限深圳南山区），建议配置正确的API Key', 'warning', 5000);
        }
      }
    }

    // 隐藏加载状态
    this._showLoading(false);

    if (!allPois || allPois.length === 0) {
      this._updateDrawStatus('未找到住宅小区，请尝试扩大圈选范围');
      window.FengShuiApp.renderCommunityList([]);
      window.FengShuiApp.events.emit('search:complete', { communities: [] });
      return;
    }

    // 去重
    const uniquePois = this._deduplicate(allPois);

    // 规范化数据
    const communities = uniquePois.map(poi => this._normalizeCommunity(poi));

    // 更新全局状态
    window.FengShuiApp.state.communities = communities;

    // 在地图上添加标记
    this.addCommunityMarkers(communities);

    // 渲染小区列表
    window.FengShuiApp.renderCommunityList(communities);

    // 更新状态提示
    this._updateDrawStatus('找到 ' + communities.length + ' 个小区');

    // 发布搜索完成事件
    window.FengShuiApp.events.emit('search:complete', {
      communities: communities,
      count: communities.length
    });

    // 显示成功 Toast
    if (window.FengShuiApp && window.FengShuiApp.showToast) {
      window.FengShuiApp.showToast('搜索完成！找到 ' + communities.length + ' 个小区', 'success', 3000);
    }

    console.log('[MapSearch] 搜索完成，共找到', communities.length, '个小区');
  },

  /**
   * 按圆心 + 半径搜索住宅小区（快速定位模式）
   * @param {Array<number>} center - [lng, lat] 圆心坐标
   * @param {number} radiusKm - 搜索半径（公里）
   */
  async searchByRadius(center, radiusKm) {
    const apiKey = window.FengShuiApp.state.apiKey;
    if (!apiKey) {
      this._showError('缺少 API Key，无法搜索');
      return;
    }

    if (!center || center.length !== 2) {
      this._showError('搜索中心点无效');
      return;
    }

    // 显示加载状态
    this._showLoading(true);
    this._updateDrawStatus('正在搜索半径 ' + radiusKm + ' 公里内的小区...');

    let allPois = [];

    try {
      console.log('[MapSearch] 尝试 PlaceSearch 半径搜索...');
      allPois = await this._searchViaRadiusPlaceSearch(center, radiusKm);
      console.log('[MapSearch] PlaceSearch 半径搜索成功，找到', allPois.length, '个POI');
    } catch (psErr) {
      console.warn('[MapSearch] PlaceSearch 半径搜索失败，尝试 Web API:', psErr.message);
      if (window.FengShuiApp && window.FengShuiApp.showToast) {
        window.FengShuiApp.showToast('JS API 搜索失败，尝试 Web API...', 'warning', 2000);
      }

      try {
        console.log('[MapSearch] 尝试 Web API 半径搜索...');
        allPois = await this._searchViaRadiusWebAPI(center, radiusKm, apiKey);
        console.log('[MapSearch] Web API 半径搜索成功，找到', allPois.length, '个POI');
      } catch (webApiErr) {
        console.error('[MapSearch] Web API 半径搜索也失败了:', webApiErr.message);
        var isKeyIssue = (webApiErr.message || '').indexOf('USERKEY_PLAT_NOMATCH') >= 0
                      || (webApiErr.message || '').indexOf('INVALID_USER_KEY') >= 0
                      || (webApiErr.message || '').indexOf('SERVICE_NOT_AVAILABLE') >= 0;
        if (window.FengShuiApp && window.FengShuiApp.showToast) {
          window.FengShuiApp.showToast(isKeyIssue ? 'Web API 不可用（Key 权限不足），使用本地演示数据...' : 'Web API 搜索也失败，使用本地演示数据...', 'warning', 2000);
        }
        // 最终回退：使用演示数据
        // 构造一个更大的多边形（使用至少 10km 半径，确保演示数据覆盖更多小区）
        var fallbackRadius = Math.max(radiusKm, 10);
        var approxDeg = fallbackRadius / 111; // 1度 ≈ 111km
        var polygonPath = [
          [center[0] - approxDeg, center[1] - approxDeg],
          [center[0] + approxDeg, center[1] - approxDeg],
          [center[0] + approxDeg, center[1] + approxDeg],
          [center[0] - approxDeg, center[1] + approxDeg]
        ];
        allPois = this._getDemoData(polygonPath);
        if (allPois.length === 0) {
          this._showError('搜索失败：三种搜索方式均未找到结果。\n建议：尝试扩大搜索半径，或检查API Key配置');
          this._showLoading(false);
          return;
        }
        console.warn('[MapSearch] 使用演示数据模式，找到', allPois.length, '个小区');
        if (window.FengShuiApp && window.FengShuiApp.showToast) {
          window.FengShuiApp.showToast('当前使用本地演示数据（仅限深圳南山区），建议配置正确的API Key', 'warning', 5000);
        }
      }
    }

    // 隐藏加载状态
    this._showLoading(false);

    if (!allPois || allPois.length === 0) {
      this._updateDrawStatus('未找到住宅小区，请尝试扩大搜索半径');
      window.FengShuiApp.renderCommunityList([]);
      window.FengShuiApp.events.emit('search:complete', { communities: [] });
      return;
    }

    // 去重
    const uniquePois = this._deduplicate(allPois);

    // 规范化数据
    const communities = uniquePois.map(poi => this._normalizeCommunity(poi));

    // 计算每个小区到搜索中心的距离（公里）
    var self = this;
    communities.forEach(function(c) {
      if (c.lng != null && c.lat != null && !isNaN(c.lng) && !isNaN(c.lat)) {
        c.distanceKm = self._distanceBetween([c.lng, c.lat], center);
      }
    });

    // 更新全局状态
    window.FengShuiApp.state.communities = communities;

    // 在地图上添加标记
    this.addCommunityMarkers(communities);

    // 渲染小区列表
    window.FengShuiApp.renderCommunityList(communities);

    // 更新状态提示
    this._updateDrawStatus('在 ' + radiusKm + ' 公里半径内找到 ' + communities.length + ' 个小区');

    // 发布搜索完成事件
    window.FengShuiApp.events.emit('search:complete', {
      communities: communities,
      count: communities.length
    });

    // 显示成功 Toast
    if (window.FengShuiApp && window.FengShuiApp.showToast) {
      window.FengShuiApp.showToast('搜索完成！半径 ' + radiusKm + ' 公里内找到 ' + communities.length + ' 个小区', 'success', 3000);
    }

    console.log('[MapSearch] 半径搜索完成，共找到', communities.length, '个小区');
  },

  /**
   * 通过 PlaceSearch 在圆形区域内搜索
   * @param {Array<number>} center - [lng, lat]
   * @param {number} radiusKm - 半径（公里）
   * @returns {Promise<Array>}
   * @private
   */
  _searchViaRadiusPlaceSearch(center, radiusKm) {
    return new Promise((resolve, reject) => {
      if (!window.AMap || !window.AMap.PlaceSearch) {
        reject(new Error('AMap.PlaceSearch 插件未加载'));
        return;
      }

      // 计算包围盒（正方形，边长为 2*radius）
      var approxDeg = radiusKm / 111; // 1度 ≈ 111km
      var bounds = new AMap.Bounds(
        [center[0] - approxDeg, center[1] - approxDeg],
        [center[0] + approxDeg, center[1] + approxDeg]
      );

      var timeoutId = setTimeout(function() {
        reject(new Error('PlaceSearch 半径搜索超时（5秒）'));
      }, 5000);

      var isResolved = false;
      var self = this;

      var placeSearch;
      try {
        placeSearch = new AMap.PlaceSearch({
          type: '120300',
          pageSize: 50,
          pageIndex: 1,
          extensions: 'all',
          autoFitView: false
        });
      } catch (ctorErr) {
        clearTimeout(timeoutId);
        reject(new Error('PlaceSearch 初始化失败: ' + (ctorErr.message || '未知错误')));
        return;
      }

      try {
        placeSearch.searchInBounds('住宅小区', bounds, function(status, result) {
          if (isResolved) return;
          isResolved = true;
          clearTimeout(timeoutId);

          if (status === 'complete' && result.info === 'OK') {
            var pois = (result.poiList && result.poiList.pois) || [];
            // 过滤：只保留在圆形区域内的 POI
            var filteredPois = pois.filter(function(poi) {
              if (!poi.location) return false;
              var lng = poi.location.lng || poi.location.getLng();
              var lat = poi.location.lat || poi.location.getLat();
              return self._distanceBetween([lng, lat], center) <= radiusKm;
            });
            console.log('[MapSearch] 半径 PlaceSearch 找到 ' + pois.length + ' 个POI，过滤后 ' + filteredPois.length + ' 个');
            resolve(filteredPois);
          } else {
            reject(new Error((result && result.info) || 'PlaceSearch 半径搜索失败（status=' + status + '）'));
          }
        });
      } catch (searchErr) {
        if (!isResolved) {
          isResolved = true;
          clearTimeout(timeoutId);
          reject(new Error('PlaceSearch.searchInBounds 调用异常: ' + (searchErr.message || '未知错误')));
        }
      }
    });
  },

  /**
   * 通过高德 Web API 进行圆形区域搜索
   * @param {Array<number>} center - [lng, lat]
   * @param {number} radiusKm - 半径（公里）
   * @param {string} apiKey - API Key
   * @returns {Promise<Array>}
   * @private
   */
  async _searchViaRadiusWebAPI(center, radiusKm, apiKey) {
    var allPois = [];
    var page = 1;
    var pageSize = 25;
    var totalCount = 0;
    var maxPages = 5;

    var fetchWithTimeout = function(url, timeoutMs) {
      timeoutMs = timeoutMs || 8000;
      var controller = new AbortController();
      var timer = setTimeout(function() { controller.abort(); }, timeoutMs);
      return fetch(url, { signal: controller.signal }).finally(function() { clearTimeout(timer); });
    };

    while (page <= maxPages) {
      var url = 'https://restapi.amap.com/v5/place/around'
        + '?location=' + center[0] + ',' + center[1]
        + '&radius=' + (radiusKm * 1000)
        + '&keywords=住宅小区|小区'
        + '&types=120300'
        + '&offset=' + pageSize
        + '&page=' + page
        + '&extensions=all'
        + '&key=' + encodeURIComponent(apiKey);

      var response = await fetchWithTimeout(url, 8000);
      if (!response.ok) {
        throw new Error('API 请求失败，HTTP状态码: ' + response.status);
      }

      var data = await response.json();

      if (data.status !== '1') {
        throw new Error('API 返回错误: ' + (data.info || '未知错误'));
      }

      var pois = data.pois || [];
      allPois.push.apply(allPois, pois);

      if (page === 1) {
        totalCount = parseInt(data.count) || 0;
        console.log('[MapSearch] Web API 半径搜索，总数:', totalCount);
      }

      if (pois.length < pageSize || allPois.length >= totalCount) {
        break;
      }
      page++;
    }

    return allPois;
  },

  /**
   * 计算两点间距离（公里），Haversine 公式
   * @param {Array<number>} p1 - [lng, lat]
   * @param {Array<number>} p2 - [lng, lat]
   * @returns {number} 距离（公里）
   * @private
   */
  _distanceBetween(p1, p2) {
    var R = 6371; // 地球半径（公里）
    var dLat = (p2[1] - p1[1]) * Math.PI / 180;
    var dLng = (p2[0] - p1[0]) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(p1[1] * Math.PI / 180) * Math.cos(p2[1] * Math.PI / 180)
      * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  },

  /**
   * 通过高德 Web API 进行多边形搜索（主方案）
   * 支持自动分页获取全部结果
   * @param {Array<[number, number]>} polygonPath - 多边形顶点
   * @param {string} apiKey - API Key
   * @returns {Promise<Array>} POI 数据数组
   * @private
   */
  async _searchViaWebAPI(polygonPath, apiKey) {
    // 构建闭合多边形字符串：lng1,lat1|lng2,lat2|...|lng1,lat1
    const pointsStr = polygonPath.map(p => p[0] + ',' + p[1]).join('|');
    const firstPoint = polygonPath[0][0] + ',' + polygonPath[0][1];
    const closedPolygon = pointsStr + '|' + firstPoint;

    const allPois = [];
    let page = 1;
    const pageSize = 25; // 每页最多25条
    let totalCount = 0;
    const maxPages = 5; // 最多5页，防止无限循环

    // 带超时的 fetch 封装
    const fetchWithTimeout = (url, timeoutMs = 8000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      return fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
    };

    // 分页拉取结果
    while (page <= maxPages) {
      const url = 'https://restapi.amap.com/v5/place/polygon'
        + '?polygon=' + encodeURIComponent(closedPolygon)
        + '&keywords=住宅小区|小区'
        + '&types=120300'
        + '&offset=' + pageSize
        + '&page=' + page
        + '&extensions=all'
        + '&key=' + encodeURIComponent(apiKey);

      const response = await fetchWithTimeout(url, 8000);
      if (!response.ok) {
        throw new Error('API 请求失败，HTTP状态码: ' + response.status);
      }

      const data = await response.json();

      if (data.status !== '1') {
        throw new Error('API 返回错误: ' + (data.info || '未知错误'));
      }

      const pois = data.pois || [];
      allPois.push(...pois);

      // 首次请求记录总数
      if (page === 1) {
        totalCount = parseInt(data.count) || 0;
        console.log('[MapSearch] Web API 搜索，总数:', totalCount);
      }

      // 判断是否还有下一页
      if (pois.length < pageSize || allPois.length >= totalCount) {
        break;
      }
      page++;
    }

    return allPois;
  },

  /**
   * 通过高德 JS API PlaceSearch 插件搜索（主方案，浏览器端无 CORS 问题）
   * @param {Array<[number, number]>} polygonPath - 多边形顶点
   * @returns {Promise<Array>} POI 数据数组
   * @private
   */
  _searchViaPlaceSearch(polygonPath) {
    return new Promise((resolve, reject) => {
      // 检查 PlaceSearch 插件是否可用
      if (!window.AMap || !window.AMap.PlaceSearch) {
        reject(new Error('AMap.PlaceSearch 插件未加载'));
        return;
      }

      // 计算多边形包围盒
      let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
      for (const p of polygonPath) {
        if (p[0] < minLng) minLng = p[0];
        if (p[0] > maxLng) maxLng = p[0];
        if (p[1] < minLat) minLat = p[1];
        if (p[1] > maxLat) maxLat = p[1];
      }
      const bounds = new AMap.Bounds(
        [minLng, minLat],
        [maxLng, maxLat]
      );

      // 搜索超时（5秒），防止回调永不触发
      const timeoutId = setTimeout(function() {
        reject(new Error('PlaceSearch 搜索超时（5秒），高德地图服务可能无响应'));
      }, 5000);

      let isResolved = false;

      let placeSearch;
      try {
        placeSearch = new AMap.PlaceSearch({
          type: '120300',       // 住宅小区类型
          pageSize: 50,
          pageIndex: 1,
          extensions: 'all',
          autoFitView: false
        });
      } catch (ctorErr) {
        clearTimeout(timeoutId);
        reject(new Error('PlaceSearch 初始化失败: ' + (ctorErr.message || '未知错误')));
        return;
      }

      // 在包围盒范围内搜索，然后过滤到多边形内
      var self = this;
      try {
        placeSearch.searchInBounds('住宅小区', bounds, function(status, result) {
        if (isResolved) return;
        isResolved = true;
        clearTimeout(timeoutId);

        if (status === 'complete' && result.info === 'OK') {
          const pois = (result.poiList && result.poiList.pois) || [];
          // 过滤：只保留在多边形内的POI
          const filteredPois = pois.filter(function(poi) {
            if (!poi.location) return false;
            const lng = poi.location.lng || poi.location.getLng();
            const lat = poi.location.lat || poi.location.getLat();
            return self._isPointInPolygon([lng, lat], polygonPath);
          });
          console.log('[MapSearch] PlaceSearch 找到 ' + pois.length + ' 个POI，过滤后 ' + filteredPois.length + ' 个');
          resolve(filteredPois);
        } else {
          reject(new Error((result && result.info) || 'PlaceSearch 搜索失败（status=' + status + '）'));
        }
      });
      } catch (searchErr) {
        if (!isResolved) {
          isResolved = true;
          clearTimeout(timeoutId);
          reject(new Error('PlaceSearch.searchInBounds 调用异常: ' + (searchErr.message || '未知错误')));
        }
      }
    });
  },

  /**
   * 判断点是否在多边形内（射线法）
   * @param {Array<number>} point - [lng, lat]
   * @param {Array<Array<number>>} polygon - 多边形顶点数组
   * @returns {boolean}
   * @private
   */
  _isPointInPolygon(point, polygon) {
    const x = point[0], y = point[1];
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i][0], yi = polygon[i][1];
      const xj = polygon[j][0], yj = polygon[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  },

  /**
   * 获取演示数据（API Key 配置异常时的回退方案）
   * 包含深圳市南山区星海名城周边3km范围内的真实住宅小区
   * @param {Array<Array<number>>} polygonPath - 多边形顶点
   * @returns {Array} POI 数据数组
   * @private
   */
  _getDemoData(polygonPath) {
    // 计算多边形中心点
    let cx = 0, cy = 0;
    for (const p of polygonPath) { cx += p[0]; cy += p[1]; }
    cx /= polygonPath.length; cy /= polygonPath.length;

    // 过滤：只返回多边形内的社区
    return demoCommunities.filter(c => {
      if (c.lng == null || c.lat == null) return false;
      return this._isPointInPolygon([c.lng, c.lat], polygonPath);
    });
  },

  // ==================== 数据规范化与去重 ====================

  /**
   * 去重：按 id 优先，辅助 name+address 匹配
   * @param {Array} pois - 原始 POI 数组
   * @returns {Array} 去重后的 POI 数组
   * @private
   */
  _deduplicate(pois) {
    const seen = new Set();
    const result = [];

    for (const poi of pois) {
      // 优先用 id 去重
      if (poi.id) {
        if (seen.has(poi.id)) continue;
        seen.add(poi.id);
        result.push(poi);
        continue;
      }

      // 无 id 时用 name + 前20位地址 去重
      const fingerprint = (poi.name || '') + '|' + ((poi.address || '').slice(0, 20));
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      result.push(poi);
    }

    if (pois.length !== result.length) {
      console.log('[MapSearch] 去重: ' + pois.length + ' → ' + result.length);
    }
    return result;
  },

  /**
   * 将高德 POI 数据规范化为标准化小区对象
   * @param {Object} poi - 高德 POI 数据
   * @returns {Object} 标准化小区对象
   * @private
   */
  _normalizeCommunity(poi) {
    // 拼接完整地址
    let address = poi.address || '';
    if (!address && poi.pname) {
      address = [poi.pname, poi.cityname, poi.adname, poi.name]
        .filter(Boolean).join('');
    }

    return {
      id: poi.id || '',
      name: poi.name || '未知小区',
      address: address,
      lng: poi.location ? poi.location.lng : (poi.lng || 0),
      lat: poi.location ? poi.location.lat : (poi.lat || 0),
      type: poi.type || '',
      // 高德扩展字段
      biz_ext: poi.biz_ext || {},
      deep_info: poi.deep_info || {},
      photos: poi.photos || [],
      // 风水评估字段（待引擎计算）
      score: null,
      scoreLevel: null,
      evaluated: false
    };
  },

  // ==================== 地图标记 ====================

  /**
   * 在地图上显示小区标记
   * @param {Array} communities - 小区列表
   * @returns {Array} 标记数组
   */
  addCommunityMarkers(communities) {
    const map = window.FengShuiApp.state.map;
    if (!map) return [];

    // 先清除旧标记
    this.clearMarkers();

    if (!communities || communities.length === 0) return [];

    communities.forEach((community) => {
      const marker = this._createMarker(community);
      if (marker) {
        this.markers.push(marker);
        this.bindMarkerEvents(marker, community);
      }
    });

    // 调整地图视野以包含所有标记
    if (this.markers.length > 0) {
      this._fitMapToMarkers();
    }

    console.log('[MapSearch] 已添加', this.markers.length, '个标记');
    return this.markers;
  },

  /**
   * 创建单个标记
   * @param {Object} community - 小区数据
   * @returns {AMap.Marker|null}
   * @private
   */
  _createMarker(community) {
    const map = window.FengShuiApp.state.map;
    if (!map) return null;

    const lng = community.lng;
    const lat = community.lat;
    if (lng == null || lat == null || isNaN(lng) || isNaN(lat)) {
      console.warn('[MapSearch] 跳过无效坐标的小区:', community.name);
      return null;
    }

    // 根据评分等级确定颜色
    const scoreLevel = community.scoreLevel || 'default';
    const color = this._getMarkerColor(scoreLevel);
    const name = community.name || '小区';

    // 自定义标记内容：彩色圆点 + 小区名
    const content = document.createElement('div');
    content.className = 'map-marker-container';
    content.innerHTML =
      '<div class="map-marker-dot" style="background:' + color + ';"></div>'
      + '<span class="map-marker-label">' + this._escapeHTML(name) + '</span>';

    // 添加基础样式（注入到页面）
    this._injectMarkerStyles();

    const marker = new AMap.Marker({
      position: [lng, lat],
      content: content,
      offset: new AMap.Pixel(-6, -6),  // 让圆点中心对准坐标
      zIndex: 100,
      animation: 'AMAP_ANIMATION_DROP'  // 掉落动画
    });

    map.add(marker);
    return marker;
  },

  /**
   * 更新单个标记的颜色
   * @param {AMap.Marker} marker - 标记实例
   * @param {string} scoreLevel - 评分等级: 'excellent' | 'good' | 'medium' | 'poor'
   */
  updateMarkerColor(marker, scoreLevel) {
    if (!marker) return;

    const color = this._getMarkerColor(scoreLevel);
    const content = marker.getContent();

    if (content) {
      // content 是 DOM 元素，找到圆点并更新颜色
      const dot = content.querySelector('.map-marker-dot');
      if (dot) {
        dot.style.background = color;
      }
    }
  },

  /**
   * 清除所有标记
   */
  clearMarkers() {
    const map = window.FengShuiApp.state.map;
    if (map) {
      this.markers.forEach(marker => {
        map.remove(marker);
      });
    }
    this.markers = [];
    console.log('[MapSearch] 已清除所有标记');
  },

  /**
   * 根据评分等级获取标记颜色
   * @param {string} scoreLevel - 评分等级
   * @returns {string} CSS 颜色值
   * @private
   */
  _getMarkerColor(scoreLevel) {
    const colors = {
      excellent: '#16a34a',   // 绿色 ≥80
      good:      '#65a30d',   // 浅绿 65-79
      medium:    '#eab308',   // 黄色 50-64
      poor:      '#dc2626',   // 红色 <50
      default:   '#94a3b8'    // 灰色 未评估
    };
    return colors[scoreLevel] || colors.default;
  },

  /**
   * 刷新所有标记颜色（筛选条件变化时调用）
   * @private
   */
  _refreshMarkerColors() {
    const communities = window.FengShuiApp.state.communities;
    if (!communities || communities.length === 0) return;

    this.markers.forEach((marker, index) => {
      const community = communities[index];
      if (community) {
        this.updateMarkerColor(marker, community.scoreLevel || 'default');
      }
    });
  },

  /**
   * 调整地图视野以包含所有标记
   * V4.0：移除 V3.7 的 isFlying 锁（不是根因），改为：
   *   1. 简单的 setFitView 调用（高德原子操作）
   *   2. 配合 saveAndRestore 防止极端情况破坏
   * @private
   */
  _fitMapToMarkers() {
    const map = window.FengShuiApp.state.map;
    if (!map || this.markers.length === 0) return;

    // V4.0 简化：直接 setFitView，不引入 isFlying 锁
    // 高德 setFitView 是原子操作，正常情况不会破坏 center
    try {
      if (this.markers.length > 10 && this.polygon) {
        map.setFitView([this.polygon]);
      } else {
        map.setFitView(null, false, this.markers);
      }
      console.log('[MapSearch] _fitMapToMarkers setFitView OK, 标记数=' + this.markers.length);
    } catch(e) {
      console.warn('[MapSearch] setFitView 失败:', e.message);
    }
  },

  /**
   * 注入标记样式到页面（仅执行一次）
   * @private
   */
  _injectMarkerStyles() {
    if (document.getElementById('map-marker-styles')) return;

    const style = document.createElement('style');
    style.id = 'map-marker-styles';
    style.textContent = `
      .map-marker-container {
        display: flex;
        flex-direction: column;
        align-items: center;
        cursor: pointer;
        pointer-events: auto;
      }
      .map-marker-dot {
        width: 14px;
        height: 14px;
        border-radius: 50%;
        border: 2px solid #ffffff;
        box-shadow: 0 1px 4px rgba(0,0,0,0.35);
        transition: transform 0.15s ease;
      }
      .map-marker-container:hover .map-marker-dot {
        transform: scale(1.3);
      }
      .map-marker-label {
        display: none;
        position: absolute;
        top: 18px;
        white-space: nowrap;
        font-size: 11px;
        color: #1e293b;
        background: rgba(255,255,255,0.95);
        padding: 2px 6px;
        border-radius: 4px;
        box-shadow: 0 1px 3px rgba(0,0,0,0.15);
        pointer-events: none;
        z-index: 10;
      }
      .map-marker-container:hover .map-marker-label {
        display: block;
      }
    `;
    document.head.appendChild(style);
  },

  // ==================== 交互事件 ====================

  /**
   * 绑定标记点击事件 → 触发小区选择和评估
   * @param {AMap.Marker} marker - 标记实例
   * @param {Object} community - 小区数据
   */
  bindMarkerEvents(marker, community) {
    if (!marker) return;

    marker.on('click', () => {
      // 在列表中查找对应小区索引
      const communities = window.FengShuiApp.state.communities;
      const index = communities.findIndex(c =>
        (c.id && c.id === community.id) ||
        (c.name === community.name && c.lng === community.lng && c.lat === community.lat)
      );

      if (index >= 0) {
        // 触发小区选择（与列表点击行为一致）
        window.FengShuiApp.selectCommunity(index);
      }

      // 发布标记点击事件
      window.FengShuiApp.events.emit('community:selected', community);
    });
  },

  /**
   * 绑定地图交互事件
   * @param {AMap.Map} map - 地图实例
   */
  bindMapEvents(map) {
    if (!map) return;

    // 地图点击 → 更新底部坐标显示
    map.on('click', (e) => {
      if (e.lnglat) {
        window.FengShuiApp.updateFooter({
          coords: e.lnglat.lng.toFixed(4) + ', ' + e.lnglat.lat.toFixed(4)
        });
      }
    });

    // 右键点击地图 → 取消圈选模式
    map.on('rightclick', () => {
      if (this.isDrawing) {
        this.stopDraw();
        this._updateDrawStatus('已取消圈选模式');
      }
    });
  },

  // ==================== 状态管理 ====================

  /**
   * 获取当前搜索模块状态
   * @returns {Object} 状态对象
   */
  getState() {
    return {
      isDrawing: this.isDrawing,
      hasPolygon: !!this.polygon,
      polygonPoints: this.drawnPoints.length,
      markerCount: this.markers.length,
      communities: window.FengShuiApp.state.communities,
      communityCount: window.FengShuiApp.state.communities.length
    };
  },

  // ==================== UI 辅助方法 ====================

  /**
   * 更新底部绘制状态提示
   * @param {string} msg - 提示信息
   * @private
   */
  _updateDrawStatus(msg) {
    const el = document.getElementById('draw-status');
    if (el) {
      el.textContent = msg;
    }
  },

  /**
   * 显示/隐藏搜索加载状态
   * @param {boolean} show - 是否显示
   * @private
   */
  _showLoading(show) {
    const searchBtn = document.getElementById('btn-search');
    const drawStatus = document.getElementById('draw-status');
    if (searchBtn) {
      if (show) {
        searchBtn.disabled = true;
        searchBtn.setAttribute('data-original-text', searchBtn.innerHTML);
        searchBtn.innerHTML = '<span class="btn-icon">⏳</span> 搜索中...';
        searchBtn.style.opacity = '0.7';
      } else {
        searchBtn.disabled = false;
        searchBtn.style.opacity = '1';
        const original = searchBtn.getAttribute('data-original-text');
        if (original) {
          searchBtn.innerHTML = original;
        }
      }
    }
    // 状态文字闪烁提示
    if (drawStatus && show) {
      drawStatus.style.color = '#2563eb';
      drawStatus.style.fontWeight = '500';
    } else if (drawStatus) {
      drawStatus.style.color = '';
      drawStatus.style.fontWeight = '';
    }
  },

  /**
   * 显示错误提示（使用 Toast 通知）
   * @param {string} msg - 错误信息
   * @private
   */
  _showError(msg) {
    this._updateDrawStatus(msg);
    console.warn('[MapSearch]', msg);
    // 使用全局 Toast 通知
    if (window.FengShuiApp && window.FengShuiApp.showToast) {
      window.FengShuiApp.showToast(msg, 'error', 5000);
    } else {
      alert(msg);
    }
    // 发布错误事件，供其他模块
    window.FengShuiApp.events.emit('app:error', { message: msg });
  },

  /**
   * HTML 转义
   * @param {string} str
   * @returns {string}
   * @private
   */
  _escapeHTML(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
};

// 暴露演示数据供 app.js 本地地址库使用
MapSearch._demoCommunities = demoCommunities;

// ==================== 全局导出与自动初始化 ====================
window.MapSearch = MapSearch;

// 自动初始化：当地图就绪时，自动调用 MapSearch.init(map)
// 若地图已就绪（AppState.map 已存在），则立即初始化
(function _autoInit() {
  if (window.FengShuiApp && window.FengShuiApp.state && window.FengShuiApp.state.map) {
    // 地图已加载完毕，直接初始化
    MapSearch.init(window.FengShuiApp.state.map);
  } else if (window.FengShuiApp && window.FengShuiApp.events) {
    // 地图尚未加载，监听 map:ready 事件
    window.FengShuiApp.events.on('map:ready', function(data) {
      if (data && data.map) {
        MapSearch.init(data.map);
      }
    });
  }
  // 如果 window.FengShuiApp 还不存在（极端情况），不做任何事
  // app.js 会先于 map-search.js 加载，所以这种情况不应发生
})();

console.log('[MapSearch] window.MapSearch 已就绪');