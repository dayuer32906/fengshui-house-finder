/**
 * 风水找房 - 罗盘组件 V2.16
 * 功能：拖动定位（容器不旋转保证拖动正确）、旋转测朝向（卡片旋转）、虚化/锁定、南北十字线固定指向真实南北
 * 版本：V2.16
 * 修复：南北线始终指向真实南北（不跟随罗盘手动旋转），十字线仅抵消地图旋转
 */

window.FengShuiCompass = {
  container: null,
  crosshairOverlay: null,  // 十字线独立覆盖层（在罗盘上方，z-index:100）
  angleDisplay: null,      // 角度显示元素
  map: null,
  initialized: false,

  // 模式状态
  isGhost: false,     // 虚化模式
  isLocked: false,    // 锁定模式

  // 当前位置（相对于地图容器左上角，px）
  posX: 60,
  posY: 60,

  // 拖动状态
  isDragging: false,
  dragStartX: 0,
  dragStartY: 0,
  compassStartX: 0,
  compassStartY: 0,

  // 旋转状态
  isRotating: false,         // 是否正在旋转
  _manualRotation: 0,        // 手动旋转角度（度）
  _rotateStartAngle: 0,      // 旋转开始时鼠标相对罗盘中心的角度
  _rotateStartManual: 0,     // 旋转开始时的 manualRotation

  // 罗盘尺寸
  size: 160,

  // 八卦方位数据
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

  /** 零神方（旺财） */
  _zeroGodDirs: ['东', '东南', '西南', '北'],

  /** 正神方（旺丁） */
  _positiveGodDirs: ['南', '西', '东北', '西北'],

  /**
   * 初始化罗盘
   * @param {AMap.Map} map - 地图实例
   */
  init(map) {
    if (this.initialized) return;
    if (!map) {
      console.warn('[Compass] 地图未就绪，跳过罗盘初始化');
      return;
    }
    this.map = map;
    this._createCompass();
    this._createCrosshairOverlay();
    this._bindMapEvents();
    this._bindInteractionEvents();
    this.initialized = true;
    console.log('[Compass] 罗盘 V2.15 初始化完成（拖动阈值40% + 十字线SVG穿透 + 南北线同步旋转）');
  },

  /**
   * 创建罗盘 DOM 元素
   */
  _createCompass() {
    if (this.container) {
      this.container.remove();
    }

    const container = document.createElement('div');
    container.className = 'fengshui-compass';
    container.style.left = this.posX + 'px';
    container.style.top = this.posY + 'px';

    // 八卦标签
    let labelsHTML = '';
    this._trigrams.forEach(tg => {
      const isZG = this._zeroGodDirs.includes(tg.d);
      const cls = isZG ? 'compass-label-zero' : 'compass-label-positive';
      labelsHTML +=
        '<div class="compass-label ' + cls + '"' +
        ' style="transform: rotate(' + tg.a + 'deg) translateY(-65px)">' +
        '<span class="compass-label-inner" style="transform: rotate(' + (-tg.a) + 'deg)">' +
        '<span class="compass-trigram">' + tg.t + '</span>' +
        '<span class="compass-dir">' + tg.d + '</span>' +
        '</span></div>';
    });

    // 方位刻度线
    let ticksHTML = '';
    for (let i = 0; i < 8; i++) {
      const angle = i * 45;
      ticksHTML +=
        '<div class="compass-tick" style="transform: rotate(' + angle + 'deg) translateY(-73px)"></div>';
    }

    container.innerHTML =
      // 控制按钮栏
      '<div class="compass-controls">' +
        '<button class="compass-btn compass-btn-ghost" title="虚化模式" data-action="ghost">○</button>' +
        '<button class="compass-btn compass-btn-lock" title="锁定位置" data-action="lock">🔓</button>' +
        '<button class="compass-btn compass-btn-reset" title="重置旋转" data-action="reset-rotation">↺</button>' +
      '</div>' +
      // 旋转环（外圈，pointer-events:none 由 CSS 控制，仅作视觉提示）
      '<div class="compass-rotate-ring">' +
        '<div class="compass-rotate-ring-inner"></div>' +
      '</div>' +
      // 罗盘主体
      '<div class="compass-card">' +
        '<div class="compass-bg-ring"></div>' +
        '<div class="compass-ticks">' + ticksHTML + '</div>' +
        '<div class="compass-labels">' + labelsHTML + '</div>' +
        // 中心拖动手柄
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
   * 创建十字线独立覆盖层（在罗盘上方，z-index:100）
   */
  _createCrosshairOverlay() {
    const mapContainer = document.getElementById('map-container');
    if (!mapContainer) return;

    if (this.crosshairOverlay) {
      this.crosshairOverlay.remove();
    }

    const overlay = document.createElement('div');
    overlay.className = 'compass-crosshair-overlay';
    overlay.innerHTML = '<svg class="compass-crosshair-svg" xmlns="http://www.w3.org/2000/svg" style="pointer-events:none"></svg>';
    mapContainer.appendChild(overlay);
    this.crosshairOverlay = overlay;

    this._updateCrosshair();
  },

  /**
   * 绑定控制按钮事件
   */
  _bindControlButtons() {
    if (!this.container) return;
    const self = this;

    this.container.querySelectorAll('.compass-btn').forEach(btn => {
      btn.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.getAttribute('data-action');
        if (action === 'ghost') self.toggleGhost();
        if (action === 'lock') self.toggleLock();
        if (action === 'reset-rotation') self.resetRotation();
      });
    });
  },

  /**
   * 绑定地图事件
   */
  _bindMapEvents() {
    if (!this.map) return;

    this.map.on('rotatechange', () => {
      this._updateRotation();
    });

    this.map.on('moveend', () => {
      this._updateCrosshair();
    });
    this.map.on('zoomend', () => {
      this._updateCrosshair();
    });

    this._updateRotation();
  },

  /**
   * 统一的交互事件绑定（拖动 + 旋转）
   * 策略：容器统一接收 mousedown，根据点击位置到中心的距离判断：
   *   - 距离 ≤ 半径的 40% → 拖动
   *   - 距离 > 半径的 40% → 旋转
   * 旋转环仅为视觉装饰，不参与事件（pointer-events: none）
   */
  _bindInteractionEvents() {
    if (!this.container) return;
    const self = this;

    // 容器统一处理 mousedown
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
      // 使用固定尺寸（160px）而非 getBoundingClientRect() 的宽高
      // 因为 CSS transform 旋转会改变 bounding box 大小，导致半径计算不准
      const radius = self.size / 2;  // 80px

      // 距离 > 40% 半径 → 旋转；否则 → 拖动
      console.log('[Compass] mousedown dist=' + dist.toFixed(0) + ' radius=' + radius + ' threshold=' + (radius * 0.4).toFixed(0) + ' → ' + (dist > radius * 0.4 ? '旋转' : '拖动'));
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
      const radius = self.size / 2;  // 80px

      if (dist > radius * 0.4) {
        self._onRotateStart({ clientX: touch.clientX, clientY: touch.clientY });
      } else {
        self._onDragStart({ clientX: touch.clientX, clientY: touch.clientY });
      }
    }, { passive: false });

    // 全局鼠标移动和释放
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

  // ==================== 旋转方法 ====================

  /**
   * 旋转开始
   */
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

  /**
   * 旋转中
   */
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
    // 十字线不需要跟随手动旋转更新（始终指向真实南北）
  },

  /**
   * 旋转结束
   */
  _onRotateEnd() {
    this.isRotating = false;
    if (this.container) {
      this.container.style.cursor = '';
      this.container.style.transition = '';
    }
    // 十字线不需要更新（仅依赖地图旋转，由 map:rotatechange 事件处理）
  },

  /**
   * 重置旋转（回到跟随地图模式）
   */
  resetRotation() {
    this._manualRotation = 0;
    this._updateRotation();
    this._updateAngleDisplay();
    this._updateCrosshair();
    console.log('[Compass] 旋转已重置');
  },

  /**
   * 更新角度显示
   */
  _updateAngleDisplay() {
    if (!this.angleDisplay) return;
    const deg = Math.round(this._manualRotation);
    this.angleDisplay.textContent = deg + '°';
    if (deg !== 0) {
      this.angleDisplay.classList.add('compass-angle-display--active');
    } else {
      this.angleDisplay.classList.remove('compass-angle-display--active');
    }
  },

  // ==================== 拖动方法 ====================

  /**
   * 拖动开始
   */
  _onDragStart(e) {
    console.log('[Compass] 拖动开始 pos:', this.posX, this.posY);
    this.isDragging = true;
    this.isRotating = false;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.compassStartX = this.posX;
    this.compassStartY = this.posY;
    this.container.style.cursor = 'grabbing';
    this.container.style.transition = 'none';
  },

  /**
   * 拖动中
   */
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

  /**
   * 拖动结束
   */
  _onDragEnd() {
    this.isDragging = false;
    if (this.container) {
      this.container.style.cursor = '';
      this.container.style.transition = '';
    }
    this._updateCrosshair();
  },

  // ==================== 模式切换 ====================

  /**
   * 切换虚化模式
   */
  toggleGhost() {
    this.isGhost = !this.isGhost;
    if (this.container) {
      this.container.classList.toggle('compass--ghost', this.isGhost);
    }
    if (this.crosshairOverlay) {
      this.crosshairOverlay.classList.toggle('compass-crosshair--ghost', this.isGhost);
    }
    const btn = this.container && this.container.querySelector('.compass-btn-ghost');
    if (btn) {
      btn.textContent = this.isGhost ? '◉' : '○';
      btn.title = this.isGhost ? '取消虚化' : '虚化模式';
    }
  },

  /**
   * 切换锁定模式
   */
  toggleLock() {
    this.isLocked = !this.isLocked;
    if (this.container) {
      this.container.classList.toggle('compass--locked', this.isLocked);
    }
    const btn = this.container && this.container.querySelector('.compass-btn-lock');
    if (btn) {
      btn.textContent = this.isLocked ? '🔒' : '🔓';
      btn.title = this.isLocked ? '解锁位置' : '锁定位置';
    }
  },

  // ==================== 定位方法 ====================

  /**
   * 锁定到小区位置（将罗盘移到小区对应的地图坐标位置）
   * @param {Object} community - 小区数据
   */
  lockToCommunity(community) {
    try {
      if (!community || !this.map || !this.container) return;
      if (community.lng == null || community.lat == null) {
        console.warn('[Compass] 小区坐标无效，跳过定位');
        return;
      }

      let pixel = null;

      // 尝试 lngLatToContainer（AMap 2.0 标准 API）
      if (typeof this.map.lngLatToContainer === 'function') {
        try {
          pixel = this.map.lngLatToContainer([community.lng, community.lat]);
        } catch (e) {
          console.warn('[Compass] lngLatToContainer 失败:', e.message);
        }
      }

      const pixelValid = pixel && pixel.x != null && pixel.y != null && !isNaN(pixel.x) && !isNaN(pixel.y);

      // 回退：手动计算像素位置
      if (!pixelValid) {
        try {
          const bounds = this.map.getBounds();
          const size = this.map.getSize();
          if (bounds && size && size.width > 0 && size.height > 0) {
            const sw = bounds.getSouthWest();
            const ne = bounds.getNorthEast();
            if (sw && ne && !isNaN(sw.lng) && !isNaN(sw.lat) && !isNaN(ne.lng) && !isNaN(ne.lat)
                && ne.lng !== sw.lng && ne.lat !== sw.lat) {
              const xRatio = (community.lng - sw.lng) / (ne.lng - sw.lng);
              const yRatio = (ne.lat - community.lat) / (ne.lat - sw.lat);
              if (!isNaN(xRatio) && !isNaN(yRatio)) {
                pixel = {
                  x: Math.round(xRatio * size.width),
                  y: Math.round(yRatio * size.height)
                };
              }
            }
          }
        } catch (e) {
          console.warn('[Compass] 手动计算像素失败:', e.message);
        }
      }

      const finalValid = pixel && pixel.x != null && pixel.y != null && !isNaN(pixel.x) && !isNaN(pixel.y);
      if (!finalValid) {
        console.warn('[Compass] 无法获取有效像素坐标，跳过罗盘定位');
        return;
      }

      // 罗盘中心对准小区位置
      this.posX = pixel.x - this.size / 2;
      this.posY = pixel.y - this.size / 2;
      this.container.style.left = this.posX + 'px';
      this.container.style.top = this.posY + 'px';

      this._updateCrosshair();

      // 不自动锁定，让用户自由拖动罗盘定位
      console.log('[Compass] 罗盘已定位到小区:', community.name,
        '像素:', Math.round(pixel.x) + ',' + Math.round(pixel.y));
    } catch (err) {
      console.error('[Compass] lockToCommunity 异常:', err.message);
    }
  },

  // ==================== 十字线（在罗盘上方，使用 setAttribute 更新 transform，确保实时渲染） ====================

  /**
   * 更新十字线（独立覆盖层，z-index:10000 在罗盘上方）
   * 使用 SVG 原生 <g transform="rotate(angle cx cy)"> 旋转，通过 setAttribute 更新
   */
  _updateCrosshair() {
    const mapContainer = document.getElementById('map-container');
    const overlay = this.crosshairOverlay;
    if (!mapContainer || !overlay) return;

    const containerW = mapContainer.clientWidth;
    const containerH = mapContainer.clientHeight;

    // 罗盘中心在容器中的坐标
    const cx = this.posX + this.size / 2;
    const cy = this.posY + this.size / 2;

    overlay.style.width = containerW + 'px';
    overlay.style.height = containerH + 'px';

    const svg = overlay.querySelector('.compass-crosshair-svg');
    if (!svg) return;

    svg.setAttribute('viewBox', '0 0 ' + containerW + ' ' + containerH);
    svg.setAttribute('width', containerW);
    svg.setAttribute('height', containerH);

    // 十字线旋转角度 = 仅抵消地图旋转（-地图旋转），不跟随手动旋转
    // 这样南北线始终指向真实地理南北，罗盘卡片旋转不影响十字线方向
    const mapRotation = (this.map && typeof this.map.getRotation === 'function') ? (this.map.getRotation() || 0) : 0;
    const totalRotation = -mapRotation;

    // 清除可能残留的 CSS transform（旧版本遗留）
    svg.style.transform = '';
    svg.style.transformOrigin = '';

    // 获取或创建旋转组
    var rotGroup = svg.querySelector('.crosshair-rot-group');
    var isNew = false;
    if (!rotGroup) {
      isNew = true;
      rotGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      rotGroup.setAttribute('class', 'crosshair-rot-group');
      svg.appendChild(rotGroup);
    }

    // 使用 setAttribute 更新 transform（比 innerHTML 更可靠）
    rotGroup.setAttribute('transform', 'rotate(' + totalRotation.toFixed(2) + ' ' + cx + ' ' + cy + ')');

    // 只在首次创建时设置内部元素
    if (isNew) {
      // 北线 - 红色虚线
      var northLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      northLine.setAttribute('x1', cx);
      northLine.setAttribute('y1', cy);
      northLine.setAttribute('x2', cx);
      northLine.setAttribute('y2', '0');
      northLine.setAttribute('stroke', '#dc2626');
      northLine.setAttribute('stroke-width', '2');
      northLine.setAttribute('stroke-dasharray', '8,5');
      northLine.setAttribute('opacity', '0.7');
      rotGroup.appendChild(northLine);

      // 南线 - 灰色虚线
      var southLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      southLine.setAttribute('x1', cx);
      southLine.setAttribute('y1', cy);
      southLine.setAttribute('x2', cx);
      southLine.setAttribute('y2', containerH);
      southLine.setAttribute('stroke', '#94a3b8');
      southLine.setAttribute('stroke-width', '1.5');
      southLine.setAttribute('stroke-dasharray', '8,5');
      southLine.setAttribute('opacity', '0.5');
      rotGroup.appendChild(southLine);

      // 东线 - 浅灰虚线
      var eastLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      eastLine.setAttribute('x1', cx);
      eastLine.setAttribute('y1', cy);
      eastLine.setAttribute('x2', containerW);
      eastLine.setAttribute('y2', cy);
      eastLine.setAttribute('stroke', '#94a3b8');
      eastLine.setAttribute('stroke-width', '1');
      eastLine.setAttribute('stroke-dasharray', '8,5');
      eastLine.setAttribute('opacity', '0.35');
      rotGroup.appendChild(eastLine);

      // 西线 - 浅灰虚线
      var westLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      westLine.setAttribute('x1', cx);
      westLine.setAttribute('y1', cy);
      westLine.setAttribute('x2', '0');
      westLine.setAttribute('y2', cy);
      westLine.setAttribute('stroke', '#94a3b8');
      westLine.setAttribute('stroke-width', '1');
      westLine.setAttribute('stroke-dasharray', '8,5');
      westLine.setAttribute('opacity', '0.35');
      rotGroup.appendChild(westLine);

      // 北向标签
      var northLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      northLabel.setAttribute('x', cx + 10);
      northLabel.setAttribute('y', '16');
      northLabel.setAttribute('fill', '#dc2626');
      northLabel.setAttribute('font-size', '13');
      northLabel.setAttribute('font-weight', 'bold');
      northLabel.setAttribute('opacity', '0.85');
      northLabel.textContent = '北 \u2191';
      rotGroup.appendChild(northLabel);

      // 南向标签
      var southLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      southLabel.setAttribute('x', cx + 10);
      southLabel.setAttribute('y', containerH - 10);
      southLabel.setAttribute('fill', '#94a3b8');
      southLabel.setAttribute('font-size', '12');
      southLabel.setAttribute('opacity', '0.65');
      southLabel.textContent = '南 \u2193';
      rotGroup.appendChild(southLabel);
    } else {
      // 更新现有线条的坐标（罗盘移动后中心点变了）
      var lines = rotGroup.querySelectorAll('line');
      if (lines.length >= 4) {
        lines[0].setAttribute('x1', cx); lines[0].setAttribute('y1', cy); lines[0].setAttribute('x2', cx); lines[0].setAttribute('y2', '0');
        lines[1].setAttribute('x1', cx); lines[1].setAttribute('y1', cy); lines[1].setAttribute('x2', cx); lines[1].setAttribute('y2', containerH);
        lines[2].setAttribute('x1', cx); lines[2].setAttribute('y1', cy); lines[2].setAttribute('x2', containerW); lines[2].setAttribute('y2', cy);
        lines[3].setAttribute('x1', cx); lines[3].setAttribute('y1', cy); lines[3].setAttribute('x2', '0'); lines[3].setAttribute('y2', cy);
      }
      var texts = rotGroup.querySelectorAll('text');
      if (texts.length >= 2) {
        texts[0].setAttribute('x', cx + 10);
        texts[1].setAttribute('x', cx + 10);
        texts[1].setAttribute('y', containerH - 10);
      }
    }

    // 获取或创建中心十字准星（不旋转，始终在罗盘中心）
    var centerGroup = svg.querySelector('.crosshair-center-group');
    if (!centerGroup) {
      centerGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      centerGroup.setAttribute('class', 'crosshair-center-group');
      svg.appendChild(centerGroup);

      var outerCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      outerCircle.setAttribute('class', 'crosshair-center-outer');
      outerCircle.setAttribute('r', '5');
      outerCircle.setAttribute('fill', 'none');
      outerCircle.setAttribute('stroke', '#dc2626');
      outerCircle.setAttribute('stroke-width', '2');
      outerCircle.setAttribute('opacity', '0.8');
      centerGroup.appendChild(outerCircle);

      var innerCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      innerCircle.setAttribute('class', 'crosshair-center-inner');
      innerCircle.setAttribute('r', '2');
      innerCircle.setAttribute('fill', '#dc2626');
      innerCircle.setAttribute('opacity', '0.9');
      centerGroup.appendChild(innerCircle);
    }

    // 更新中心准星位置
    var outerC = centerGroup.querySelector('.crosshair-center-outer');
    var innerC = centerGroup.querySelector('.crosshair-center-inner');
    if (outerC) { outerC.setAttribute('cx', cx); outerC.setAttribute('cy', cy); }
    if (innerC) { innerC.setAttribute('cx', cx); innerC.setAttribute('cy', cy); }
  },

  // ==================== 旋转更新 ====================

  /**
   * 更新罗盘旋转
   * 手动旋转优先级高于地图旋转
   */
  _updateRotation() {
    if (!this.container || !this.map) return;

    const mapRotation = this.map.getRotation() || 0;
    const manualRotation = this._manualRotation || 0;

    // 总旋转 = 反向地图旋转 + 手动旋转
    const totalRotation = -mapRotation + manualRotation;

    this.container.style.setProperty('--compass-rotation', totalRotation.toFixed(2) + 'deg');
  },

  // ==================== 销毁 ====================

  /**
   * 销毁罗盘
   */
  destroy() {
    if (this.container) {
      this.container.remove();
      this.container = null;
    }
    if (this.crosshairOverlay) {
      this.crosshairOverlay.remove();
      this.crosshairOverlay = null;
    }
    this.map = null;
    this.initialized = false;
  }
};