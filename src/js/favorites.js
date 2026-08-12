/**
 * 风水找房 - 收藏夹模块
 * 收藏小区 + localStorage 持久化 + 收藏面板 + V6.3 后端同步
 * 版本：V2.1
 */

window.FavoritesManager = {
  _key: 'fengshui_favorites',
  _data: null, // 缓存
  _userId: 'default', // V6.3 起支持多用户隔离
  _backendBaseUrl: (typeof window !== 'undefined' && window.FengShuiApp && window.FengShuiApp.state && window.FengShuiApp.state.backendBaseUrl)
    || 'http://localhost:8766',
  _syncEnabled: true, // V6.3 启用后端同步（失败时回退 localStorage）

  /**
   * 加载收藏数据
   * @returns {Array}
   */
  _load() {
    if (this._data !== null) return this._data;
    try {
      const raw = localStorage.getItem(this._key);
      this._data = raw ? JSON.parse(raw) : [];
    } catch (e) {
      console.warn('[Favorites] 数据加载失败:', e);
      this._data = [];
    }
    return this._data;
  },

  /**
   * 保存收藏数据到 localStorage
   */
  _save() {
    try {
      localStorage.setItem(this._key, JSON.stringify(this._data));
    } catch (e) {
      console.warn('[Favorites] 数据保存失败:', e);
    }
  },

  /**
   * V6.3：从后端拉取收藏（best-effort，失败时回退 localStorage）
   * @returns {Promise<Array>}
   */
  async _loadFromBackend() {
    if (!this._syncEnabled) return this._load();
    try {
      const url = this._backendBaseUrl + '/api/favorites?user_id=' + encodeURIComponent(this._userId);
      const ctrl = new AbortController();
      const timer = setTimeout(function() { ctrl.abort(); }, 5000);
      const resp = await fetch(url, { signal: ctrl.signal, headers: { 'Accept': 'application/json' } });
      clearTimeout(timer);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const body = await resp.json();
      const items = (body.favorites || []).map(function (e) {
        return {
          id: e.community_id,
          name: e.community_name,
          address: e.community_address,
          lng: e.community_lng,
          lat: e.community_lat,
          score: e.score,
          favoritedAt: e.created_at,
          _source: 'backend'
        };
      });
      console.log('[Favorites] 从后端加载 ' + items.length + ' 条收藏');
      return items;
    } catch (e) {
      console.warn('[Favorites] 后端加载失败，回退 localStorage:', e.message);
      return this._load();
    }
  },

  /**
   * V6.3：同步单条收藏到后端
   * @param {string} action - 'add' | 'remove'
   * @param {Object} community
   */
  async _syncToBackend(action, community) {
    if (!this._syncEnabled) return;
    const id = community.id || community.name;
    try {
      if (action === 'add') {
        const url = this._backendBaseUrl + '/api/favorites';
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: this._userId,
            community_id: id,
            community_name: community.name || '',
            community_address: community.address || '',
            community_lng: typeof community.lng === 'number' ? community.lng : 0,
            community_lat: typeof community.lat === 'number' ? community.lat : 0,
            score: community.score || 0
          })
        });
        if (!resp.ok) throw new Error('POST HTTP ' + resp.status);
      } else if (action === 'remove') {
        const url = this._backendBaseUrl + '/api/favorites/' + encodeURIComponent(id)
          + '?user_id=' + encodeURIComponent(this._userId);
        const resp = await fetch(url, { method: 'DELETE' });
        if (!resp.ok && resp.status !== 404) throw new Error('DELETE HTTP ' + resp.status);
      }
    } catch (e) {
      console.warn('[Favorites] 后端同步失败（已写 localStorage）:', e.message);
    }
  },

  /**
   * 获取所有收藏（优先内存缓存）
   * @returns {Array}
   */
  getAll() {
    return this._load().slice();
  },

  /**
   * V6.3：从后端重新加载收藏并替换内存
   * @returns {Promise<Array>}
   */
  async refresh() {
    const items = await this._loadFromBackend();
    this._data = items;
    this._save();
    return items;
  },

  /**
   * 获取收藏数量
   * @returns {number}
   */
  count() {
    return this._load().length;
  },

  /**
   * 检查是否已收藏
   * @param {Object} community - 小区数据
   * @returns {boolean}
   */
  isFavorited(community) {
    if (!community) return false;
    const id = community.id || community.name;
    return this._load().some(function (f) { return (f.id || f.name) === id; });
  },

  /**
   * 添加收藏
   * @param {Object} community - 小区数据
   * @returns {boolean} 是否成功添加
   */
  add(community) {
    if (!community || !community.name) return false;
    if (this.isFavorited(community)) return false;

    const item = {
      id: community.id || community.name,
      name: community.name,
      address: community.address || '',
      lng: community.lng,
      lat: community.lat,
      score: community.score || 0,
      evaluation: community.evaluation ? {
        totalScore: community.evaluation.totalScore,
        level: community.evaluation.level,
        cssClass: community.evaluation.cssClass,
        layoutType: community.evaluation.layoutType,
        zeroPositiveCheck: community.evaluation.zeroPositiveCheck
      } : null,
      favoritedAt: new Date().toISOString()
    };

    this._data = this._load();
    this._data.push(item);
    this._save();

    // V6.3 后端同步（best-effort）
    this._syncToBackend('add', community);

    console.log('[Favorites] 已收藏:', item.name);
    return true;
  },

  /**
   * 移除收藏
   * @param {Object} community - 小区数据
   * @returns {boolean}
   */
  remove(community) {
    if (!community) return false;
    const id = community.id || community.name;
    this._data = this._load();
    const before = this._data.length;
    this._data = this._data.filter(function (f) { return (f.id || f.name) !== id; });
    if (this._data.length < before) {
      this._save();

      // V6.3 后端同步（best-effort）
      this._syncToBackend('remove', community);

      console.log('[Favorites] 已取消收藏:', community.name);
      return true;
    }
    return false;
  },

  /**
   * 切换收藏状态
   * @param {Object} community - 小区数据
   * @returns {string} 'added' | 'removed' | 'none'
   */
  toggle(community) {
    if (this.isFavorited(community)) {
      this.remove(community);
      return 'removed';
    } else {
      this.add(community);
      return 'added';
    }
  }
};

// ==================== 收藏夹 UI ====================

window.FavoritesUI = {
  initialized: false,

  /**
   * 初始化收藏夹 UI
   */
  init() {
    if (this.initialized) return;
    this._bindEvents();
    this._updateBadge();
    this.initialized = true;
    console.log('[FavoritesUI] 收藏夹 UI 初始化完成');
  },

  /**
   * 绑定事件
   */
  _bindEvents() {
    // 收藏夹切换按钮
    const btnFav = document.getElementById('btn-favorites');
    if (btnFav) {
      btnFav.addEventListener('click', () => this._togglePanel());
    }

    // 收藏夹关闭按钮
    const btnClose = document.getElementById('favorites-close-btn');
    if (btnClose) {
      btnClose.addEventListener('click', () => this._hidePanel());
    }

    // 监听收藏状态变化
    if (window.FengShuiApp && window.FengShuiApp.events) {
      window.FengShuiApp.events.on('favorites:changed', () => {
        this._updateBadge();
        this._refreshPanel();
        this._refreshListStars();
      });
    }
  },

  /**
   * 切换收藏夹面板显示
   */
  _togglePanel() {
    const panel = document.getElementById('favorites-section');
    const communitySection = document.getElementById('community-section');
    if (!panel) return;

    const isHidden = panel.classList.contains('hidden');
    if (isHidden) {
      this._showPanel();
    } else {
      this._hidePanel();
    }
  },

  /**
   * 显示收藏夹面板
   */
  _showPanel() {
    const panel = document.getElementById('favorites-section');
    const communitySection = document.getElementById('community-section');
    const evaluationSection = document.getElementById('evaluation-section');
    const helpSection = document.getElementById('help-section');

    if (panel) panel.classList.remove('hidden');
    if (communitySection) communitySection.classList.add('hidden');
    if (evaluationSection) evaluationSection.classList.add('hidden');
    if (helpSection) helpSection.classList.add('hidden');

    this._refreshPanel();
  },

  /**
   * 隐藏收藏夹面板
   */
  _hidePanel() {
    const panel = document.getElementById('favorites-section');
    const communitySection = document.getElementById('community-section');

    if (panel) panel.classList.add('hidden');
    if (communitySection) communitySection.classList.remove('hidden');
  },

  /**
   * 更新收藏夹徽章
   */
  _updateBadge() {
    const badge = document.getElementById('favorites-badge');
    const count = FavoritesManager.count();
    if (badge) {
      badge.textContent = String(count);
      badge.style.display = count > 0 ? '' : 'none';
    }
  },

  /**
   * 刷新收藏夹面板内容
   */
  _refreshPanel() {
    const listEl = document.getElementById('favorites-list');
    if (!listEl) return;

    const favorites = FavoritesManager.getAll();

    if (favorites.length === 0) {
      listEl.innerHTML =
        '<div class="empty-state">' +
          '<div class="empty-icon">⭐</div>' +
          '<p class="empty-text">收藏夹为空</p>' +
          '<p class="empty-hint">点击小区卡片上的 ⭐ 按钮收藏心仪的小区</p>' +
        '</div>';
      return;
    }

    // 按收藏时间倒序
    favorites.sort((a, b) => new Date(b.favoritedAt) - new Date(a.favoritedAt));

    let html = '';
    favorites.forEach((fav, index) => {
      const score = fav.score || 0;
      const scoreClass = window.FengShuiApp.getScoreClass(score);

      // 评估标签
      let evalTags = '';
      if (fav.evaluation) {
        if (fav.evaluation.layoutType) {
          const lt = fav.evaluation.layoutType;
          evalTags += '<span class="tag">' + window.FengShuiApp.escapeHtml(lt.name || lt.type) + '</span>';
        }
        if (fav.evaluation.zeroPositiveCheck && fav.evaluation.zeroPositiveCheck.type === 'zeroGod') {
          evalTags += '<span class="tag">收' + window.FengShuiApp.escapeHtml(fav.evaluation.zeroPositiveCheck.direction) + '气</span>';
        }
      }

      html +=
        '<div class="community-card" data-fav-index="' + index + '"' +
        ' onclick="window.FavoritesUI._goToFavorite(' + index + ')">' +
          '<div class="community-card-header">' +
            '<span class="community-card-name">' + window.FengShuiApp.escapeHtml(fav.name) + '</span>' +
            '<span class="score-badge ' + scoreClass + '">' + score + '</span>' +
          '</div>' +
          '<div class="community-card-address">' + window.FengShuiApp.escapeHtml(fav.address) + '</div>' +
          '<div class="community-card-footer">' +
            '<div class="community-card-tags">' + evalTags + '</div>' +
            '<button class="btn-fav-remove" title="取消收藏"' +
            ' onclick="event.stopPropagation(); window.FavoritesUI._removeFavorite(' + index + ')"' +
            '>★</button>' +
          '</div>' +
        '</div>';
    });

    listEl.innerHTML = html;
  },

  /**
   * 刷新小区列表中的收藏星标
   */
  _refreshListStars() {
    const cards = document.querySelectorAll('#community-list .community-card');
    const appState = window.FengShuiApp.state;
    if (!appState) return;

    cards.forEach(card => {
      const index = parseInt(card.getAttribute('data-index'));
      const community = appState.communities[index];
      if (!community) return;

      const starBtn = card.querySelector('.btn-fav-star');
      if (starBtn) {
        const isFav = FavoritesManager.isFavorited(community);
        starBtn.textContent = isFav ? '★' : '☆';
        starBtn.classList.toggle('btn-fav-star--active', isFav);
        starBtn.title = isFav ? '取消收藏' : '添加到收藏夹';
      }
    });
  },

  /**
   * 跳转到收藏的小区
   * @param {number} index
   */
  _goToFavorite(index) {
    const favorites = FavoritesManager.getAll();
    const fav = favorites[index];
    if (!fav) return;

    // 先隐藏收藏夹面板
    this._hidePanel();

    // 定位到小区位置
    const map = window.FengShuiApp.state.map;
    if (map && fav.lng != null && fav.lat != null) {
      map.setZoomAndCenter(16, [fav.lng, fav.lat]);
    }

    // 显示 toast
    if (window.FengShuiApp.showToast) {
      window.FengShuiApp.showToast('已定位到「' + fav.name + '」', 'info', 3000);
    }
  },

  /**
   * 移除收藏
   * @param {number} index
   */
  _removeFavorite(index) {
    const favorites = FavoritesManager.getAll();
    const fav = favorites[index];
    if (!fav) return;

    FavoritesManager.remove(fav);

    if (window.FengShuiApp.showToast) {
      window.FengShuiApp.showToast('已取消收藏「' + fav.name + '」', 'info', 2500);
    }

    // 触发事件
    if (window.FengShuiApp && window.FengShuiApp.events) {
      window.FengShuiApp.events.emit('favorites:changed', {});
    }
  },

  /**
   * 收藏/取消收藏当前小区
   * @param {Object} community - 小区数据
   */
  toggleFavorite(community) {
    if (!community) return;

    const result = FavoritesManager.toggle(community);

    if (result === 'added' && window.FengShuiApp.showToast) {
      window.FengShuiApp.showToast('已收藏「' + community.name + '」', 'success', 2500);
    } else if (result === 'removed' && window.FengShuiApp.showToast) {
      window.FengShuiApp.showToast('已取消收藏「' + community.name + '」', 'info', 2500);
    }

    // 触发事件
    if (window.FengShuiApp && window.FengShuiApp.events) {
      window.FengShuiApp.events.emit('favorites:changed', {});
    }
  }
};