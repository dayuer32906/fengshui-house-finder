/**
 * 风水找房 - 罗盘组件 V2.21
 * 参考"一起看地图"APP：全屏红色十字辅助线 + 八卦罗盘 + 底部工具栏
 * 功能：
 *   1. 半透明八卦罗盘（可拖动定位小区，200×200 加大尺寸）
 *   2. 全屏红色南北/东西十字辅助线（实时跟随地图旋转）
 *   3. 底部工具栏：透明度、天心线、锁定、跟随、磁偏角、关闭
 *   4. 磁偏角显示（基于地理坐标估算）
 *   5. 中心准星 + 罗盘旋转 + 重置按钮
 *   6. 地图旋转时十字线反向补偿，南北线始终指向真实南北
 *   7. 跟随模式：罗盘中心方位 + 旋转环随地图旋转
 * 版本：V2.21（加大罗盘尺寸 + 强化"一起看地图"风格 + 中心方位标识）
 */

window.FengShuiCompass = {
  container: null,           // 罗盘主容器
  crosshairOverlay: null,    // 全屏十字线覆盖层
  bottomToolbar: null,       // 底部工具栏
  declinationDisplay: null,  // 磁偏角显示元素
  map: null,
  initialized: false,

  // 模式状态
  isGhost: false,            // 虚化模式（半透明）
  isLocked: false,           // 锁定位置
  isFollowMap: true,         // 跟随模式：true=十字线随地图反向旋转（南北永远朝上）；false=十字线固定
  showTianXin: true,         // 显示天心线（地图中心十字）
  opacity: 0.9,              // 罗盘透明度（0.3-1.0）

  // 磁偏角
  declination: 0,            // 当前磁偏角（度，正=东偏，负=西偏）

  // 位置
  posX: 40,
  posY: 40,

  // 拖动状态
  isDragging: false,
  dragStartX: 0,
  dragStartY: 0,
  compassStartX: 0,
  compassStartY: 0,

  // 旋转状态
  isRotating: false,
  _manualRotation: 0,
  _rotateStartAngle: 0,
  _rotateStartManual: 0,

  // 罗盘尺寸
  size: 200,

  // 八卦方位
  _trigrams: [
    { t: '坎', d: '北', e: '水', a: 0 },
    { t: '艮', d: '东北', e: '土', a: 45 },
    { t: '震', d: '东', e: '木', a: 90 },
    { t: '巽', d: '东南', e: '木', a: 135 },
    { t: '离', d: '南', e: '火', a: 180 },
    { t: '坤', d: '西南', e: '土', a: 225 },
    { t: '兑', d: '西', e: '金', a: 270 },
    { t: '乾', d: '西北', e: '金', a: 315 },
  ],

  _zeroGodDirs: ['东', '东南', '西南', '北'],
  _positiveGodDirs: ['南', '西', '东北', '西北'],

  /**
   * 初始化罗盘
   */
  init(map) {
    if (this.initialized) return;
    if (!map) {
      console.warn('[Compass] 地图未就绪，跳过罗盘初始化');
      return;
    }
    this.map = map;
    this._computeDeclination();
    this._createCompass();
    this._createCrosshairOverlay();
    this._createBottomToolbar();
    this._bindMapEvents();
    this._bindInteractionEvents();
    this.initialized = true;
    console.log('[Compass] 罗盘 V2.20 初始化完成（参考一起看地图APP）');
  },

  /**
   * 计算磁偏角（基于经纬度的简化估算）
   * 中国地区磁偏角一般在 -10°（西偏）到 +5°（东偏）之间
   * 简化公式：declination ≈ -10 + (lng - 75) * 0.2
   * 仅作示意，真实值需查 WMM 模型
   */
  _computeDeclination() {
    if (!this.map) {
      this.declination = 0;
      return;
    }
    try {
      var c = this.map.getCenter();
      if (c && !isNaN(c.lng) && !isNaN(c.lat)) {
        // 简化估算：中国东部 lng≈120 → 偏角约 -3°；西部 lng≈75 → 偏角约 -10°
        this.declination = Math.round((-10 + (c.lng - 75) * 0.18) * 10) / 10;
      } else {
        this.declination = 0;
      }
    } catch(e) {
      this.declination = 0;
    }
    this._updateDeclinationDisplay();
  },

  _updateDeclinationDisplay() {
    if (!this.declinationDisplay) return;
    var sign = this.declination > 0 ? '+' : '';
    this.declinationDisplay.textContent = '磁偏角 ' + sign + this.declination.toFixed(1) + '°';
  },

  // ==================== 创建 DOM ====================

  _createCompass() {
    if (this.container) this.container.remove();
    const container = document.createElement('div');
    container.className = 'fengshui-compass';
    container.style.left = this.posX + 'px';
    container.style.top = this.posY + 'px';
    container.style.opacity = this.opacity;
    container.style.width = this.size + 'px';
    container.style.height = this.size + 'px';

    // 八卦标签（强化"一起看地图"风格：每方位都有大字+小字）
    let labelsHTML = '';
    this._trigrams.forEach(tg => {
      const isZG = this._zeroGodDirs.includes(tg.d);
      const cls = isZG ? 'compass-label-zero' : 'compass-label-positive';
      const labelRadius = (this.size / 2) - 30;
      labelsHTML +=
        '<div class="compass-label ' + cls + '"' +
        ' style="transform: rotate(' + tg.a + 'deg) translateY(-' + labelRadius + 'px)">' +
        '<span class="compass-label-inner" style="transform: rotate(' + (-tg.a) + 'deg)">' +
        '<span class="compass-trigram">' + tg.t + '</span>' +
        '<span class="compass-dir">' + tg.d + '</span>' +
        '</span></div>';
    });

    // 刻度（24 节气，每 15° 一格）
    let ticksHTML = '';
    for (let i = 0; i < 24; i++) {
      const angle = i * 15;
      const isMain = (i % 3 === 0);
      ticksHTML += '<div class="compass-tick' + (isMain ? ' compass-tick-main' : '') +
        '" style="transform: rotate(' + angle + 'deg) translateY(-' + (this.size / 2 - 8) + 'px)"></div>';
    }

    // 罗盘主体（参考"一起看地图"：清晰分区 + 大字方位 + 中心"北"字）
    container.innerHTML =
      // 顶部控制按钮（虚化/锁定/重置）
      '<div class="compass-controls">' +
        '<button class="compass-btn compass-btn-ghost" title="虚化模式" data-action="ghost">○</button>' +
        '<button class="compass-btn compass-btn-lock" title="锁定位置" data-action="lock">🔓</button>' +
        '<button class="compass-btn compass-btn-reset" title="重置旋转" data-action="reset-rotation">↺</button>' +
      '</div>' +
      // 旋转环
      '<div class="compass-rotate-ring">' +
        '<div class="compass-rotate-ring-inner"></div>' +
      '</div>' +
      // 罗盘主体
      '<div class="compass-card">' +
        '<div class="compass-bg-ring"></div>' +
        '<div class="compass-ticks">' + ticksHTML + '</div>' +
        '<div class="compass-labels">' + labelsHTML + '</div>' +
        // 中心"北"字标识（参考一起看地图APP：清晰大字）
        '<div class="compass-center">' +
          '<div class="compass-needle-n">▲</div>' +
          '<div class="compass-center-text">北</div>' +
          '<div class="compass-needle-s">▼</div>' +
        '</div>' +
      '</div>' +
      // 角度显示
      '<div class="compass-angle-display">0°</div>';

    document.getElementById('map-container').appendChild(container);
    this.container = container;
    this.angleDisplay = container.querySelector('.compass-angle-display');
    this._bindControlButtons();
  },

  /**
   * 创建全屏十字辅助线覆盖层（南北线红色 + 东西线红色，醒目）
   * 参考"一起看地图"APP：全屏贯穿、实线
   */
  _createCrosshairOverlay() {
    const mapContainer = document.getElementById('map-container');
    if (!mapContainer) return;
    if (this.crosshairOverlay) this.crosshairOverlay.remove();

    const overlay = document.createElement('div');
    overlay.className = 'compass-crosshair-overlay';
    overlay.innerHTML =
      '<svg class="compass-crosshair-svg" xmlns="http://www.w3.org/2000/svg" style="pointer-events:none">' +
      '</svg>';
    mapContainer.appendChild(overlay);
    this.crosshairOverlay = overlay;
    this._updateCrosshair();
  },

  /**
   * 创建底部工具栏（参考"一起看地图"APP：透明度、天心线、锁定、跟随、磁偏角、关闭）
   */
  _createBottomToolbar() {
    const mapContainer = document.getElementById('map-container');
    if (!mapContainer) return;
    if (this.bottomToolbar) this.bottomToolbar.remove();

    const toolbar = document.createElement('div');
    toolbar.className = 'compass-bottom-toolbar';
    toolbar.innerHTML =
      // 透明度滑块
      '<div class="toolbar-item toolbar-opacity" title="罗盘透明度">' +
        '<span class="toolbar-icon">👁</span>' +
        '<input type="range" min="30" max="100" value="' + Math.round(this.opacity * 100) + '" class="opacity-slider" />' +
      '</div>' +
      // 天心线开关
      '<button class="toolbar-btn toolbar-tianxin" title="天心线（地图中心十字）" data-action="tianxin">' +
        '<span class="toolbar-icon">✛</span>' +
        '<span class="toolbar-label">天心线</span>' +
      '</button>' +
      // 锁定
      '<button class="toolbar-btn toolbar-lock" title="锁定罗盘位置" data-action="lock2">' +
        '<span class="toolbar-icon">🔓</span>' +
        '<span class="toolbar-label">锁定</span>' +
      '</button>' +
      // 跟随模式
      '<button class="toolbar-btn toolbar-follow" title="跟随：十字线反向地图旋转（南北永远朝上）" data-action="follow">' +
        '<span class="toolbar-icon">🧭</span>' +
        '<span class="toolbar-label">跟随</span>' +
      '</button>' +
      // 磁偏角显示
      '<div class="toolbar-item toolbar-declination" title="磁偏角（基于经纬度估算）">' +
        '<span class="toolbar-icon">🧲</span>' +
        '<span class="toolbar-declination-text">磁偏角 --</span>' +
      '</div>' +
      // 关闭
      '<button class="toolbar-btn toolbar-close" title="关闭罗盘" data-action="close">' +
        '<span class="toolbar-icon">✕</span>' +
        '<span class="toolbar-label">关闭</span>' +
      '</button>';

    mapContainer.appendChild(toolbar);
    this.bottomToolbar = toolbar;
    this.declinationDisplay = toolbar.querySelector('.toolbar-declination-text');
    this._updateDeclinationDisplay();
    this._updateToolbarState();
    this._bindToolbarEvents();
  },

  _updateToolbarState() {
    if (!this.bottomToolbar) return;
    // 透明度滑块
    var slider = this.bottomToolbar.querySelector('.opacity-slider');
    if (slider) slider.value = Math.round(this.opacity * 100);
    // 锁定按钮状态
    var lockBtn = this.bottomToolbar.querySelector('.toolbar-lock .toolbar-icon');
    if (lockBtn) lockBtn.textContent = this.isLocked ? '🔒' : '🔓';
    // 跟随按钮状态
    var followBtn = this.bottomToolbar.querySelector('.toolbar-follow');
    if (followBtn) {
      if (this.isFollowMap) followBtn.classList.add('toolbar-btn--active');
      else followBtn.classList.remove('toolbar-btn--active');
    }
    // 天心线按钮状态
    var tianxinBtn = this.bottomToolbar.querySelector('.toolbar-tianxin');
    if (tianxinBtn) {
      if (this.showTianXin) tianxinBtn.classList.add('toolbar-btn--active');
      else tianxinBtn.classList.remove('toolbar-btn--active');
    }
  },

  _bindToolbarEvents() {
    if (!this.bottomToolbar) return;
    const self = this;

    // 透明度滑块
    var slider = this.bottomToolbar.querySelector('.opacity-slider');
    if (slider) {
      slider.addEventListener('input', function(e) {
        self.opacity = parseInt(e.target.value) / 100;
        if (self.container) self.container.style.opacity = self.opacity;
      });
      slider.addEventListener('mousedown', function(e) { e.stopPropagation(); });
      slider.addEventListener('click', function(e) { e.stopPropagation(); });
    }

    // 按钮
    this.bottomToolbar.querySelectorAll('.toolbar-btn').forEach(btn => {
      btn.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.getAttribute('data-action');
        if (action === 'tianxin') {
          self.showTianXin = !self.showTianXin;
          self._updateCrosshair();
        }
        if (action === 'lock2') self.toggleLock();
        if (action === 'follow') {
          self.isFollowMap = !self.isFollowMap;
          self._updateCrosshair();
        }
        if (action === 'close') self.close();
        self._updateToolbarState();
      });
    });
  },

  _bindControlButtons() {
    if (!this.container) return;
    const self = this;
    this.container.querySelectorAll('.compass-btn').forEach(btn => {
      btn.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.getAttribute('data-action');
        if (action === 'ghost') self.toggleGhost();
        if (action === 'lock') self.toggleLock();
        if (action === 'reset-rotation') self.resetRotation();
        self._updateToolbarState();
      });
    });
  },

  _bindMapEvents() {
    if (!this.map) return;
    this.map.on('rotatechange', () => { this._updateRotation(); this._updateCrosshair(); });
    this.map.on('moveend', () => { this._updateCrosshair(); this._computeDeclination(); });
    this.map.on('zoomend', () => { this._updateCrosshair(); });
    this._updateRotation();
  },

  _bindInteractionEvents() {
    if (!this.container) return;
    const self = this;

    this.container.addEventListener('mousedown', (e) => {
      if (e.target.closest('.compass-btn')) return;
      if (self.isLocked) return;
      e.preventDefault();
      const rect = self.container.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const radius = self.size / 2;
      if (dist > radius * 0.4) {
        self._onRotateStart(e);
      } else {
        self._onDragStart(e);
      }
    });

    this.container.addEventListener('touchstart', (e) => {
      if (e.target.closest('.compass-btn')) return;
      if (self.isLocked) return;
      if (e.touches.length !== 1) return;
      e.preventDefault();
      const rect = self.container.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const touch = e.touches[0];
      const dx = touch.clientX - cx;
      const dy = touch.clientY - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const radius = self.size / 2;
      if (dist > radius * 0.4) {
        self._onRotateStart({ clientX: touch.clientX, clientY: touch.clientY });
      } else {
        self._onDragStart({ clientX: touch.clientX, clientY: touch.clientY });
      }
    }, { passive: false });

    document.addEventListener('mousemove', (e) => {
      if (self.isDragging) self._onDragMove(e);
      if (self.isRotating) self._onRotateMove(e);
    });
    document.addEventListener('mouseup', () => {
      if (self.isDragging) self._onDragEnd();
      if (self.isRotating) self._onRotateEnd();
    });
    document.addEventListener('touchmove', (e) => {
      if (self.isDragging && e.touches.length === 1) {
        const touch = e.touches[0];
        self._onDragMove({ clientX: touch.clientX, clientY: touch.clientY });
      }
      if (self.isRotating && e.touches.length === 1) {
        const touch = e.touches[0];
        self._onRotateMove({ clientX: touch.clientX, clientY: touch.clientY });
      }
    }, { passive: false });
    document.addEventListener('touchend', () => {
      if (self.isDragging) self._onDragEnd();
      if (self.isRotating) self._onRotateEnd();
    });
  },

  // ==================== 旋转 ====================

  _onRotateStart(e) {
    this.isRotating = true;
    this.isDragging = false;
    const rect = this.container.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    this._rotateStartAngle = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
    this._rotateStartManual = this._manualRotation;
    if (this.container) {
      this.container.style.cursor = 'grabbing';
      this.container.style.transition = 'none';
    }
  },

  _onRotateMove(e) {
    if (!this.isRotating || !this.container) return;
    const rect = this.container.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const currentAngle = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
    let delta = currentAngle - this._rotateStartAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    this._manualRotation = ((this._rotateStartManual + delta) % 360 + 360) % 360;
    this._updateRotation();
    this._updateAngleDisplay();
  },

  _onRotateEnd() {
    this.isRotating = false;
    if (this.container) {
      this.container.style.cursor = '';
      this.container.style.transition = '';
    }
  },

  resetRotation() {
    this._manualRotation = 0;
    this._updateRotation();
    this._updateAngleDisplay();
    this._updateCrosshair();
  },

  _updateAngleDisplay() {
    if (!this.angleDisplay) return;
    const deg = Math.round(this._manualRotation);
    this.angleDisplay.textContent = deg + '°';
    if (deg !== 0) this.angleDisplay.classList.add('compass-angle-display--active');
    else this.angleDisplay.classList.remove('compass-angle-display--active');
  },

  // ==================== 拖动 ====================

  _onDragStart(e) {
    this.isDragging = true;
    this.isRotating = false;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.compassStartX = this.posX;
    this.compassStartY = this.posY;
    this.container.style.cursor = 'grabbing';
    this.container.style.transition = 'none';
  },

  _onDragMove(e) {
    if (!this.isDragging || !this.container) return;
    const dx = e.clientX - this.dragStartX;
    const dy = e.clientY - this.dragStartY;
    this.posX = this.compassStartX + dx;
    this.posY = this.compassStartY + dy;
    this.container.style.left = this.posX + 'px';
    this.container.style.top = this.posY + 'px';
    this._updateCrosshair();
  },

  _onDragEnd() {
    this.isDragging = false;
    if (this.container) {
      this.container.style.cursor = '';
      this.container.style.transition = '';
    }
    this._updateCrosshair();
  },

  // ==================== 模式切换 ====================

  toggleGhost() {
    this.isGhost = !this.isGhost;
    if (this.container) this.container.classList.toggle('compass--ghost', this.isGhost);
    if (this.crosshairOverlay) this.crosshairOverlay.classList.toggle('compass-crosshair--ghost', this.isGhost);
    const btn = this.container && this.container.querySelector('.compass-btn-ghost');
    if (btn) {
      btn.textContent = this.isGhost ? '◉' : '○';
      btn.title = this.isGhost ? '取消虚化' : '虚化模式';
    }
  },

  toggleLock() {
    this.isLocked = !this.isLocked;
    if (this.container) this.container.classList.toggle('compass--locked', this.isLocked);
    const btn = this.container && this.container.querySelector('.compass-btn-lock');
    if (btn) {
      btn.textContent = this.isLocked ? '🔒' : '🔓';
      btn.title = this.isLocked ? '解锁位置' : '锁定位置';
    }
  },

  /**
   * 关闭罗盘（隐藏罗盘 + 十字线 + 工具栏）
   */
  close() {
    if (this.container) this.container.style.display = 'none';
    if (this.crosshairOverlay) this.crosshairOverlay.style.display = 'none';
    if (this.bottomToolbar) this.bottomToolbar.style.display = 'none';
    console.log('[Compass] 罗盘已关闭');
  },

  /**
   * 显示罗盘
   */
  show() {
    if (this.container) this.container.style.display = '';
    if (this.crosshairOverlay) this.crosshairOverlay.style.display = '';
    if (this.bottomToolbar) this.bottomToolbar.style.display = '';
  },

  // ==================== 定位 ====================

  lockToCommunity(community) {
    try {
      if (!community || !this.map || !this.container) return;
      if (community.lng == null || community.lat == null) return;
      let pixel = null;
      if (typeof this.map.lngLatToContainer === 'function') {
        try {
          pixel = this.map.lngLatToContainer([community.lng, community.lat]);
        } catch (e) {}
      }
      const pixelValid = pixel && pixel.x != null && pixel.y != null && !isNaN(pixel.x) && !isNaN(pixel.y);
      if (!pixelValid) {
        try {
          const bounds = this.map.getBounds();
          const size = this.map.getSize();
          if (bounds && size && size.width > 0 && size.height > 0) {
            const sw = bounds.getSouthWest();
            const ne = bounds.getNorthEast();
            if (sw && ne && ne.lng !== sw.lng && ne.lat !== sw.lat) {
              const xRatio = (community.lng - sw.lng) / (ne.lng - sw.lng);
              const yRatio = (ne.lat - community.lat) / (ne.lat - sw.lat);
              if (!isNaN(xRatio) && !isNaN(yRatio)) {
                pixel = { x: Math.round(xRatio * size.width), y: Math.round(yRatio * size.height) };
              }
            }
          }
        } catch (e) {}
      }
      if (!pixel || pixel.x == null || pixel.y == null || isNaN(pixel.x) || isNaN(pixel.y)) return;
      this.posX = pixel.x - this.size / 2;
      this.posY = pixel.y - this.size / 2;
      this.container.style.left = this.posX + 'px';
      this.container.style.top = this.posY + 'px';
      this._updateCrosshair();
      this.show();
    } catch (err) {
      console.error('[Compass] lockToCommunity 异常:', err.message);
    }
  },

  // ==================== 十字线 ====================

  _updateCrosshair() {
    const mapContainer = document.getElementById('map-container');
    const overlay = this.crosshairOverlay;
    if (!mapContainer || !overlay) return;
    const containerW = mapContainer.clientWidth;
    const containerH = mapContainer.clientHeight;
    // 罗盘中心
    const cx = this.posX + this.size / 2;
    const cy = this.posY + this.size / 2;
    // 地图中心（用于天心线）
    const mapCx = containerW / 2;
    const mapCy = containerH / 2;

    overlay.style.width = containerW + 'px';
    overlay.style.height = containerH + 'px';

    const svg = overlay.querySelector('.compass-crosshair-svg');
    if (!svg) return;
    svg.setAttribute('viewBox', '0 0 ' + containerW + ' ' + containerH);
    svg.setAttribute('width', containerW);
    svg.setAttribute('height', containerH);

    // 跟随模式：十字线反向地图旋转，南北永远朝上
    const mapRotation = (this.map && typeof this.map.getRotation === 'function') ? (this.map.getRotation() || 0) : 0;
    const totalRotation = this.isFollowMap ? -mapRotation : 0;

    svg.style.transform = '';
    svg.style.transformOrigin = '';

    var rotGroup = svg.querySelector('.crosshair-rot-group');
    var isNew = false;
    if (!rotGroup) {
      isNew = true;
      rotGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      rotGroup.setAttribute('class', 'crosshair-rot-group');
      svg.appendChild(rotGroup);
    }
    rotGroup.setAttribute('transform', 'rotate(' + totalRotation.toFixed(2) + ' ' + cx + ' ' + cy + ')');

    if (isNew) {
      // ===== 参考"一起看地图"APP：红色全屏十字辅助线 =====
      // 北线（红、粗、实线）
      var northLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      northLine.setAttribute('class', 'crosshair-n');
      northLine.setAttribute('x1', cx); northLine.setAttribute('y1', cy);
      northLine.setAttribute('x2', cx); northLine.setAttribute('y2', '0');
      northLine.setAttribute('stroke', '#ef4444');
      northLine.setAttribute('stroke-width', '2.5');
      northLine.setAttribute('opacity', '0.9');
      rotGroup.appendChild(northLine);

      // 南线（红、粗、实线）
      var southLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      southLine.setAttribute('class', 'crosshair-s');
      southLine.setAttribute('x1', cx); southLine.setAttribute('y1', cy);
      southLine.setAttribute('x2', cx); southLine.setAttribute('y2', containerH);
      southLine.setAttribute('stroke', '#ef4444');
      southLine.setAttribute('stroke-width', '2');
      southLine.setAttribute('opacity', '0.7');
      rotGroup.appendChild(southLine);

      // 东线（橙红、中等、实线）
      var eastLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      eastLine.setAttribute('class', 'crosshair-e');
      eastLine.setAttribute('x1', cx); eastLine.setAttribute('y1', cy);
      eastLine.setAttribute('x2', containerW); eastLine.setAttribute('y2', cy);
      eastLine.setAttribute('stroke', '#f97316');
      eastLine.setAttribute('stroke-width', '1.5');
      eastLine.setAttribute('opacity', '0.5');
      rotGroup.appendChild(eastLine);

      // 西线（橙红、中等、实线）
      var westLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      westLine.setAttribute('class', 'crosshair-w');
      westLine.setAttribute('x1', cx); westLine.setAttribute('y1', cy);
      westLine.setAttribute('x2', '0'); westLine.setAttribute('y2', cy);
      westLine.setAttribute('stroke', '#f97316');
      westLine.setAttribute('stroke-width', '1.5');
      westLine.setAttribute('opacity', '0.5');
      rotGroup.appendChild(westLine);

      // N 标签
      var northLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      northLabel.setAttribute('class', 'crosshair-label-n');
      northLabel.setAttribute('x', cx + 6); northLabel.setAttribute('y', '20');
      northLabel.setAttribute('fill', '#ef4444');
      northLabel.setAttribute('font-size', '18');
      northLabel.setAttribute('font-weight', 'bold');
      northLabel.setAttribute('opacity', '0.95');
      northLabel.textContent = 'N 北';
      rotGroup.appendChild(northLabel);

      // S 标签
      var southLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      southLabel.setAttribute('class', 'crosshair-label-s');
      southLabel.setAttribute('x', cx + 6); southLabel.setAttribute('y', containerH - 8);
      southLabel.setAttribute('fill', '#ef4444');
      southLabel.setAttribute('font-size', '14');
      southLabel.setAttribute('font-weight', 'bold');
      southLabel.setAttribute('opacity', '0.85');
      southLabel.textContent = 'S 南';
      rotGroup.appendChild(southLabel);

      // E 标签
      var eastLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      eastLabel.setAttribute('class', 'crosshair-label-e');
      eastLabel.setAttribute('x', containerW - 38); eastLabel.setAttribute('y', cy - 6);
      eastLabel.setAttribute('fill', '#f97316');
      eastLabel.setAttribute('font-size', '13');
      eastLabel.setAttribute('font-weight', 'bold');
      eastLabel.setAttribute('opacity', '0.85');
      eastLabel.textContent = 'E 东';
      rotGroup.appendChild(eastLabel);

      // W 标签
      var westLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      westLabel.setAttribute('class', 'crosshair-label-w');
      westLabel.setAttribute('x', '6'); westLabel.setAttribute('y', cy - 6);
      westLabel.setAttribute('fill', '#f97316');
      westLabel.setAttribute('font-size', '13');
      westLabel.setAttribute('font-weight', 'bold');
      westLabel.setAttribute('opacity', '0.85');
      westLabel.textContent = 'W 西';
      rotGroup.appendChild(westLabel);
    } else {
      // 更新坐标
      var lines = rotGroup.querySelectorAll('line');
      if (lines.length >= 4) {
        lines[0].setAttribute('x1', cx); lines[0].setAttribute('y1', cy); lines[0].setAttribute('x2', cx); lines[0].setAttribute('y2', '0');
        lines[1].setAttribute('x1', cx); lines[1].setAttribute('y1', cy); lines[1].setAttribute('x2', cx); lines[1].setAttribute('y2', containerH);
        lines[2].setAttribute('x1', cx); lines[2].setAttribute('y1', cy); lines[2].setAttribute('x2', containerW); lines[2].setAttribute('y2', cy);
        lines[3].setAttribute('x1', cx); lines[3].setAttribute('y1', cy); lines[3].setAttribute('x2', '0'); lines[3].setAttribute('y2', cy);
      }
      var texts = rotGroup.querySelectorAll('text');
      if (texts.length >= 4) {
        texts[0].setAttribute('x', cx + 6);  // N
        texts[1].setAttribute('x', cx + 6); texts[1].setAttribute('y', containerH - 8);  // S
        texts[2].setAttribute('y', cy - 6);  // E
        texts[3].setAttribute('y', cy - 6);  // W
      }
    }

    // ===== 中心准星（不旋转，固定十字） =====
    var centerGroup = svg.querySelector('.crosshair-center-group');
    if (!centerGroup) {
      centerGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      centerGroup.setAttribute('class', 'crosshair-center-group');
      svg.appendChild(centerGroup);

      var outerC = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      outerC.setAttribute('class', 'crosshair-center-outer');
      outerC.setAttribute('r', '10');
      outerC.setAttribute('fill', 'none');
      outerC.setAttribute('stroke', '#dc2626');
      outerC.setAttribute('stroke-width', '2');
      outerC.setAttribute('opacity', '0.85');
      centerGroup.appendChild(outerC);

      var innerC = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      innerC.setAttribute('class', 'crosshair-center-inner');
      innerC.setAttribute('r', '3');
      innerC.setAttribute('fill', '#dc2626');
      centerGroup.appendChild(innerC);

      var crossH = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      crossH.setAttribute('class', 'crosshair-center-h');
      crossH.setAttribute('stroke', '#dc2626');
      crossH.setAttribute('stroke-width', '2');
      centerGroup.appendChild(crossH);

      var crossV = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      crossV.setAttribute('class', 'crosshair-center-v');
      crossV.setAttribute('stroke', '#dc2626');
      crossV.setAttribute('stroke-width', '2');
      centerGroup.appendChild(crossV);
    }
    var outerC = centerGroup.querySelector('.crosshair-center-outer');
    var innerC = centerGroup.querySelector('.crosshair-center-inner');
    var crossH = centerGroup.querySelector('.crosshair-center-h');
    var crossV = centerGroup.querySelector('.crosshair-center-v');
    if (outerC) { outerC.setAttribute('cx', cx); outerC.setAttribute('cy', cy); }
    if (innerC) { innerC.setAttribute('cx', cx); innerC.setAttribute('cy', cy); }
    if (crossH) { crossH.setAttribute('x1', cx - 16); crossH.setAttribute('y1', cy); crossH.setAttribute('x2', cx + 16); crossH.setAttribute('y2', cy); }
    if (crossV) { crossV.setAttribute('x1', cx); crossV.setAttribute('y1', cy - 16); crossV.setAttribute('x2', cx); crossV.setAttribute('y2', cy + 16); }

    // ===== 天心线（地图中心十字，独立于罗盘位置） =====
    var tianxinGroup = svg.querySelector('.tianxin-group');
    if (this.showTianXin) {
      if (!tianxinGroup) {
        tianxinGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        tianxinGroup.setAttribute('class', 'tianxin-group');
        svg.appendChild(tianxinGroup);
        // 天心线：虚线小十字，标识地图正中心
        var txH = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        txH.setAttribute('class', 'tianxin-h');
        txH.setAttribute('stroke', '#06b6d4');
        txH.setAttribute('stroke-width', '1');
        txH.setAttribute('stroke-dasharray', '4,4');
        txH.setAttribute('opacity', '0.6');
        tianxinGroup.appendChild(txH);
        var txV = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        txV.setAttribute('class', 'tianxin-v');
        txV.setAttribute('stroke', '#06b6d4');
        txV.setAttribute('stroke-width', '1');
        txV.setAttribute('stroke-dasharray', '4,4');
        txV.setAttribute('opacity', '0.6');
        tianxinGroup.appendChild(txV);
        var txC = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        txC.setAttribute('class', 'tianxin-c');
        txC.setAttribute('r', '4');
        txC.setAttribute('fill', 'none');
        txC.setAttribute('stroke', '#06b6d4');
        txC.setAttribute('stroke-width', '1');
        txC.setAttribute('opacity', '0.7');
        tianxinGroup.appendChild(txC);
      }
      tianxinGroup.style.display = '';
      var txH = tianxinGroup.querySelector('.tianxin-h');
      var txV = tianxinGroup.querySelector('.tianxin-v');
      var txC = tianxinGroup.querySelector('.tianxin-c');
      if (txH) { txH.setAttribute('x1', mapCx - 20); txH.setAttribute('y1', mapCy); txH.setAttribute('x2', mapCx + 20); txH.setAttribute('y2', mapCy); }
      if (txV) { txV.setAttribute('x1', mapCx); txV.setAttribute('y1', mapCy - 20); txV.setAttribute('x2', mapCx); txV.setAttribute('y2', mapCy + 20); }
      if (txC) { txC.setAttribute('cx', mapCx); txC.setAttribute('cy', mapCy); }
    } else if (tianxinGroup) {
      tianxinGroup.style.display = 'none';
    }
  },

  // ==================== 旋转更新 ====================

  _updateRotation() {
    if (!this.container || !this.map) return;
    const mapRotation = this.map.getRotation() || 0;
    const manualRotation = this._manualRotation || 0;
    const totalRotation = -mapRotation + manualRotation;
    this.container.style.setProperty('--compass-rotation', totalRotation.toFixed(2) + 'deg');
  },

  // ==================== 销毁 ====================

  destroy() {
    if (this.container) { this.container.remove(); this.container = null; }
    if (this.crosshairOverlay) { this.crosshairOverlay.remove(); this.crosshairOverlay = null; }
    if (this.bottomToolbar) { this.bottomToolbar.remove(); this.bottomToolbar = null; }
    this.map = null;
    this.initialized = false;
  }
};
