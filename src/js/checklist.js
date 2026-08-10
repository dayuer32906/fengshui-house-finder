/**
 * 风水找房 - 现场验证清单生成模块
 * 负责：基于评估结果生成个性化现场看房验证清单，支持打印和导出
 * 版本：V1.0
 *
 * 依赖：window.FengShuiApp（全局状态 + 事件总线）、window.FengShuiEngine.rules（清单模板）
 * 对外暴露：window.Checklist
 */

// ==================== 现场验证清单模块 ====================
const Checklist = {

  /** @type {Object|null} 当前清单数据 */
  _current: null,

  /** @type {Object} 个性化规则映射：煞气/加分类型 → 清单区块 + 提示 */
  personalizationRules: {
    // 路冲 → 门口观察区块
    'luChong': {
      section: 'doorView',
      item: 'corridorDirection',
      message: '⚠️ 地图分析显示可能存在路冲，请重点确认走道是否直冲大门'
    },
    // 反弓水 → 周边环境区块（明堂整洁项）
    'fanGongShui': {
      section: 'surroundings',
      item: 'mingTangClean',
      message: '⚠️ 道路可能呈反弓形，门前弧形道路凸向房屋为反弓水'
    },
    // 白虎过堂 → 青龙白虎方区块
    'baiHuGuoTang': {
      section: 'dragonTiger',
      item: 'leftRightCompare',
      message: '⚠️ 右侧建筑可能高于左侧（白虎过堂），现场确认白虎方是否过强'
    },
    // 尖角冲射 → 周边环境区块
    'jianJiaoChongShe': {
      section: 'surroundings',
      item: 'sharpCornerCheck',
      message: '⚠️ 检测到可能的尖角冲射，请现场确认3倍房屋长度内有无建筑锐角指向'
    },
    // 城门诀 → 门向确认区块
    'chengMenJue': {
      section: 'doorOrientation',
      item: 'actualDoorDirection',
      message: '✅ 门朝向为零神方，旺财格局，请确认实际朝向与地图一致'
    }
  },

  // ==================== 1. 清单生成 ====================

  /**
   * 生成现场验证清单
   * 从 fengshui-rules.json 加载清单模板，根据评估结果个性化定制
   * @param {Object} community - 小区数据 {name, address, lng, lat, id}
   * @param {Object} evaluation - 评估结果 {totalScore, level, shaQiDetections, bonuses, ...}
   * @returns {Object} 完整清单对象
   */
  generate(community, evaluation) {
    // 获取清单模板
    const rules = window.FengShuiEngine && window.FengShuiEngine.rules;
    const template = rules && rules.checklistTemplate;
    if (!template) {
      console.warn('[Checklist] 清单模板未加载，请先初始化风水引擎');
      return null;
    }

    // 深拷贝模板区块，避免修改原始数据
    const sections = JSON.parse(JSON.stringify(template.sections));

    // 为每个 item 添加 checked 状态和个性化字段
    sections.forEach(section => {
      section.items.forEach(item => {
        item.checked = false;
        item._personalized = null;
      });
    });

    // 收集检测到的煞气类型和加分项
    const detectedTypes = this._collectDetectedTypes(evaluation);

    // 应用个性化提示
    this._applyPersonalization(sections, detectedTypes, evaluation);

    // 添加水体检测提示
    this._addWaterHint(sections, community, evaluation);

    // 构建完整清单对象
    const checklistData = {
      community: {
        id: community.id || (community.name + '_' + community.lng + '_' + community.lat),
        name: community.name || '未知小区',
        address: community.address || '',
        lng: community.lng,
        lat: community.lat
      },
      evaluation: {
        totalScore: evaluation.totalScore || 0,
        level: evaluation.level || '未知',
        summary: evaluation.summary || ''
      },
      generatedAt: this._formatDateTime(new Date()),
      sections: sections
    };

    // 从 localStorage 恢复勾选状态
    this._loadCheckState(checklistData);

    this._current = checklistData;
    console.log('[Checklist] 清单生成完成，共', sections.length, '个区块');

    return checklistData;
  },

  /**
   * 收集评估结果中的煞气类型和加分项 ID
   * @param {Object} evaluation - 评估结果
   * @returns {Set<string>} 检测到的类型集合
   * @private
   */
  _collectDetectedTypes(evaluation) {
    const types = new Set();

    // 从煞气检测中收集类型
    if (evaluation.shaQiDetections) {
      evaluation.shaQiDetections.forEach(sha => {
        if (sha && sha.type) types.add(sha.type);
      });
    }

    // 从扣分项中收集类型（兼容 penalties 格式）
    if (evaluation.penalties) {
      evaluation.penalties.forEach(p => {
        if (p && p.type) types.add(p.type);
      });
    }

    // 从加分项中收集类型
    if (evaluation.bonuses) {
      evaluation.bonuses.forEach(b => {
        if (b && b.id) types.add(b.id);
      });
    }

    return types;
  },

  /**
   * 应用个性化提示到清单区块
   * @param {Array} sections - 清单区块数组
   * @param {Set<string>} detectedTypes - 检测到的类型集合
   * @param {Object} evaluation - 评估结果
   * @private
   */
  _applyPersonalization(sections, detectedTypes, evaluation) {
    detectedTypes.forEach(type => {
      const rule = this.personalizationRules[type];
      if (!rule) return;

      // 找到对应的区块
      const section = sections.find(s => s.id === rule.section);
      if (!section) return;

      // 找到对应的清单项
      const item = section.items.find(i => i.id === rule.item);
      if (!item) return;

      // 设置个性化提示
      item._personalized = rule.message;
    });

    // 门向确认区块：如果有门朝向数据，添加目标朝向提示
    if (evaluation.houseInfo && evaluation.houseInfo.doorDirection != null) {
      const section = sections.find(s => s.id === 'doorOrientation');
      if (section) {
        const item = section.items.find(i => i.id === 'actualDoorDirection');
        if (item && !item._personalized) {
          const dir = evaluation.houseInfo.doorDirection;
          const engine = window.FengShuiEngine;
          if (engine && engine.formatDirection) {
            item._personalized = '目标朝向：' + engine.formatDirection(dir) + ' — 请现场用指南针确认';
          } else {
            item._personalized = '目标朝向：' + Math.round(dir) + '° — 请现场用指南针确认';
          }
        }
      }
    }
  },

  /**
   * 添加水体检测提示到周边环境区块
   * @param {Array} sections - 清单区块数组
   * @param {Object} community - 小区数据
   * @param {Object} evaluation - 评估结果
   * @private
   */
  _addWaterHint(sections, community, evaluation) {
    // 尝试从周边分析缓存中获取水体数据
    let hasWater = false;
    try {
      const communityId = community.id || (community.name + '_' + community.lng + '_' + community.lat);
      if (window.SurroundingAnalysis && window.SurroundingAnalysis.getCached) {
        const cached = window.SurroundingAnalysis.getCached(communityId);
        if (cached && cached.waterAnalysis && cached.waterAnalysis.waterBodies) {
          hasWater = cached.waterAnalysis.waterBodies.length > 0;
        }
      }
    } catch (e) {
      // 缓存不可用时静默跳过
    }

    // 如果未从缓存中获取，检查评估结果中是否有水体相关扣分
    if (!hasWater && evaluation) {
      const penalties = evaluation.penalties || [];
      if (penalties.some(p => p.type === 'zeroPositiveReverse')) {
        hasWater = true;
      }
    }

    if (hasWater) {
      const section = sections.find(s => s.id === 'surroundings');
      if (section) {
        // 添加水体检查项
        section.items.push({
          id: 'waterCheck',
          question: '确认水体方位和流向',
          type: 'text',
          critical: false,
          notes: '水体方位影响财运，零神方见水为吉',
          checked: false,
          _personalized: '🌊 附近有水体，请确认水体方位和流向（零神方见水旺财，正神方见水散气）'
        });
      }
    }
  },

  // ==================== 2. 清单渲染 ====================

  /**
   * 渲染清单 UI
   * 在评估报告面板中展示完整的现场验证清单
   * @param {Object} checklistData - 清单数据对象
   */
  render(checklistData) {
    if (!checklistData) {
      console.warn('[Checklist] 渲染失败：清单数据为空');
      return;
    }

    this._current = checklistData;

    // 获取评估内容容器
    const content = document.getElementById('evaluation-content');
    if (!content) {
      console.warn('[Checklist] 渲染失败：找不到 evaluation-content 容器');
      return;
    }

    // 确保评估面板可见
    document.getElementById('manual-input-section').classList.add('hidden');
    document.getElementById('evaluation-section').classList.remove('hidden');

    // 构建清单 HTML
    const html = this._buildChecklistHTML(checklistData);

    // 渲染到容器
    content.innerHTML = html;

    // 绑定交互事件
    this._bindChecklistEvents(checklistData);

    console.log('[Checklist] 清单已渲染');
  },

  /**
   * 构建清单 HTML 结构
   * @param {Object} data - 清单数据
   * @returns {string} HTML 字符串
   * @private
   */
  _buildChecklistHTML(data) {
    const community = data.community;
    const evaluation = data.evaluation;
    const scoreClass = this._getScoreClass(evaluation.totalScore);

    let html = '';

    // 标题区
    html += '<div class="checklist-container">';
    html += '<div class="checklist-header">';
    html += '<div class="checklist-title-row">';
    html += '<span class="checklist-icon">📋</span>';
    html += '<span class="checklist-title">现场验证清单 — ' + this._escapeHtml(community.name) + '</span>';
    html += '</div>';
    html += '<div class="checklist-meta">';
    html += '<span>评分：<span class="checklist-score ' + scoreClass + '">' + evaluation.totalScore + '分</span></span>';
    html += '<span>｜</span>';
    html += '<span>推荐等级：<span class="checklist-score ' + scoreClass + '">' + this._escapeHtml(evaluation.level) + '</span></span>';
    html += '<span>｜</span>';
    html += '<span>生成时间：' + this._escapeHtml(data.generatedAt) + '</span>';
    html += '</div>';
    html += '</div>';

    // 分隔线
    html += '<div class="checklist-divider"></div>';

    // 区块内容
    const sections = data.sections || [];
    sections.forEach((section, sectionIndex) => {
      html += '<div class="checklist-section" data-section-id="' + section.id + '">';
      html += '<div class="checklist-section-title">📌 ' + this._escapeHtml(section.title) + '</div>';

      const items = section.items || [];
      items.forEach((item, itemIndex) => {
        const isCheckbox = item.type === 'boolean';
        const globalIndex = sectionIndex * 100 + itemIndex; // 简易全局索引
        const checked = item.checked || false;

        html += '<div class="checklist-item" data-section="' + section.id + '" data-item="' + item.id + '">';

        // 选择框
        html += '<div class="checklist-item-row">';
        if (isCheckbox) {
          html += '<label class="checklist-checkbox-label">';
          html += '<input type="checkbox" class="checklist-checkbox" data-index="' + globalIndex + '"'
            + (checked ? ' checked' : '') + '>';
          html += '<span class="checklist-checkbox-custom"></span>';
          html += '</label>';
        } else {
          html += '<span class="checklist-item-prefix">▸</span>';
        }

        // 问题文字
        html += '<span class="checklist-item-question">' + this._escapeHtml(item.question) + '</span>';

        // 关键标记
        if (item.critical) {
          html += '<span class="checklist-item-critical">[关键]</span>';
        }

        html += '</div>';

        // 提示信息
        if (item.notes || item._personalized) {
          html += '<div class="checklist-item-notes">';
          if (item._personalized) {
            html += '<span class="checklist-item-personalized">→ ' + this._escapeHtml(item._personalized) + '</span>';
          } else if (item.notes) {
            html += '<span class="checklist-item-default-note">→ 提示：' + this._escapeHtml(item.notes) + '</span>';
          }
          html += '</div>';
        }

        html += '</div>'; // .checklist-item
      });

      html += '</div>'; // .checklist-section
    });

    // 操作按钮区
    html += '<div class="checklist-divider"></div>';
    html += '<div class="checklist-actions">';
    html += '<button class="btn btn-secondary checklist-btn" id="checklist-btn-print">🖨️ 打印清单</button>';
    html += '<button class="btn btn-secondary checklist-btn" id="checklist-btn-copy">📋 复制文本</button>';
    html += '<button class="btn btn-secondary checklist-btn" id="checklist-btn-save">💾 保存</button>';
    html += '<button class="btn btn-secondary checklist-btn" id="checklist-btn-back">← 返回评估</button>';
    html += '</div>';

    html += '</div>'; // .checklist-container

    return html;
  },

  /**
   * 绑定清单交互事件
   * @param {Object} checklistData - 清单数据
   * @private
   */
  _bindChecklistEvents(checklistData) {
    // Checkbox 勾选事件
    const checkboxes = document.querySelectorAll('.checklist-checkbox');
    checkboxes.forEach(cb => {
      cb.addEventListener('change', () => {
        this._onCheckboxChange(checklistData, cb);
      });
    });

    // 打印按钮
    const btnPrint = document.getElementById('checklist-btn-print');
    if (btnPrint) {
      btnPrint.addEventListener('click', () => this.print(checklistData));
    }

    // 复制文本按钮
    const btnCopy = document.getElementById('checklist-btn-copy');
    if (btnCopy) {
      btnCopy.addEventListener('click', () => this.exportAsText(checklistData));
    }

    // 保存按钮
    const btnSave = document.getElementById('checklist-btn-save');
    if (btnSave) {
      btnSave.addEventListener('click', () => this._saveToLocal(checklistData));
    }

    // 返回评估按钮
    const btnBack = document.getElementById('checklist-btn-back');
    if (btnBack) {
      btnBack.addEventListener('click', () => this._goBackToReport());
    }
  },

  /**
   * Checkbox 状态变更处理
   * @param {Object} checklistData - 清单数据
   * @param {HTMLInputElement} checkbox - 被点击的 checkbox
   * @private
   */
  _onCheckboxChange(checklistData, checkbox) {
    const globalIndex = parseInt(checkbox.getAttribute('data-index'));
    if (isNaN(globalIndex)) return;

    const sectionIndex = Math.floor(globalIndex / 100);
    const itemIndex = globalIndex % 100;

    const sections = checklistData.sections;
    if (sectionIndex >= 0 && sectionIndex < sections.length) {
      const items = sections[sectionIndex].items;
      if (itemIndex >= 0 && itemIndex < items.length) {
        items[itemIndex].checked = checkbox.checked;
        // 保存到 localStorage
        this._saveCheckState(checklistData);
      }
    }
  },

  // ==================== 3. 打印功能 ====================

  /**
   * 打印清单
   * 使用 window.print() 配合 CSS @media print 优化打印样式
   * @param {Object} checklistData - 清单数据
   */
  print(checklistData) {
    if (!checklistData && this._current) {
      checklistData = this._current;
    }
    if (!checklistData) {
      console.warn('[Checklist] 打印失败：清单数据为空');
      return;
    }

    // 注入打印样式
    this._injectPrintStyles();

    // 创建打印专用容器
    this._createPrintContainer(checklistData);

    // 触发打印
    setTimeout(() => {
      window.print();

      // 打印完成后清理
      setTimeout(() => {
        this._cleanupPrint();
      }, 500);
    }, 300);
  },

  /**
   * 注入打印样式
   * @private
   */
  _injectPrintStyles() {
    // 避免重复注入
    if (document.getElementById('checklist-print-style')) return;

    const style = document.createElement('style');
    style.id = 'checklist-print-style';
    style.textContent = `
      @media print {
        /* 隐藏地图、导航、非清单内容 */
        #map-container,
        #app-header,
        #api-key-section,
        #action-section,
        #filter-section,
        #community-section,
        #manual-input-section,
        #panel-footer,
        .checklist-actions,
        .btn,
        #checklist-print-container .checklist-actions {
          display: none !important;
        }

        /* 左侧面板全宽显示 */
        #left-panel {
          width: 100% !important;
          max-width: 100% !important;
          border: none !important;
          padding: 0 !important;
          margin: 0 !important;
        }

        #evaluation-section {
          display: block !important;
          border: none !important;
        }

        #evaluation-content {
          max-height: none !important;
          overflow: visible !important;
        }

        /* 清单打印样式 */
        body {
          font-size: 14px;
          color: #000;
          background: #fff;
        }

        .checklist-container {
          padding: 10px !important;
        }

        .checklist-header {
          text-align: center;
          margin-bottom: 16px;
          border-bottom: 2px solid #000;
          padding-bottom: 12px;
        }

        .checklist-title {
          font-size: 20px;
          font-weight: bold;
        }

        .checklist-section-title {
          font-size: 16px;
          font-weight: bold;
          margin-top: 16px;
          margin-bottom: 8px;
          border-bottom: 1px solid #ccc;
          padding-bottom: 4px;
        }

        .checklist-item {
          margin: 6px 0;
          padding-left: 16px;
        }

        .checklist-item-question {
          font-weight: 500;
        }

        .checklist-item-notes {
          font-size: 12px;
          color: #555;
          padding-left: 24px;
        }

        .checklist-item-row {
          display: flex;
          align-items: flex-start;
          gap: 6px;
        }

        .checklist-checkbox-label {
          display: inline-block;
          width: 18px;
          height: 18px;
          border: 1.5px solid #000;
          border-radius: 2px;
          position: relative;
          flex-shrink: 0;
          margin-top: 1px;
        }

        .checklist-checkbox {
          display: none;
        }

        .checklist-item-critical {
          font-size: 11px;
          color: #c00;
          font-weight: bold;
        }

        .checklist-item-personalized {
          color: #c00;
          font-weight: 500;
        }

        .checklist-divider {
          border-top: 1px dashed #999;
          margin: 12px 0;
        }

        .checklist-meta {
          font-size: 12px;
          color: #555;
          margin-top: 4px;
        }

        @page {
          margin: 1.5cm;
          size: A4;
        }
      }
    `;
    document.head.appendChild(style);
  },

  /**
   * 创建打印专用容器
   * @param {Object} checklistData - 清单数据
   * @private
   */
  _createPrintContainer(checklistData) {
    // 确保评估面板可见
    document.getElementById('manual-input-section').classList.add('hidden');
    document.getElementById('evaluation-section').classList.remove('hidden');

    // 渲染清单到评估内容区
    this.render(checklistData);
  },

  /**
   * 清理打印相关 DOM
   * @private
   */
  _cleanupPrint() {
    // 保留打印样式，以便用户再次打印
    // 不做清理，保持样式在页面中
  },

  // ==================== 4. 导出功能 ====================

  /**
   * 导出清单为纯文本并复制到剪贴板
   * @param {Object} checklistData - 清单数据
   * @returns {string} 纯文本格式清单
   */
  exportAsText(checklistData) {
    if (!checklistData && this._current) {
      checklistData = this._current;
    }
    if (!checklistData) {
      console.warn('[Checklist] 导出失败：清单数据为空');
      return '';
    }

    const text = this._buildTextChecklist(checklistData);

    // 复制到剪贴板
    this._copyToClipboard(text);

    return text;
  },

  /**
   * 构建纯文本格式清单
   * @param {Object} data - 清单数据
   * @returns {string} 纯文本清单
   * @private
   */
  _buildTextChecklist(data) {
    const community = data.community;
    const evaluation = data.evaluation;
    let lines = [];

    // 标题
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('📋 现场验证清单 — ' + community.name);
    lines.push('评分: ' + evaluation.totalScore + '分 | 推荐等级: ' + evaluation.level);
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('');

    // 各区块
    const sections = data.sections || [];
    sections.forEach(section => {
      lines.push('📌 ' + section.title);

      const items = section.items || [];
      items.forEach(item => {
        const checked = item.checked ? '☑' : '☐';
        let line = '  ' + checked + ' ' + item.question;
        if (item.critical) {
          line += ' [关键]';
        }
        lines.push(line);

        // 提示信息
        if (item._personalized) {
          lines.push('    → ' + item._personalized);
        } else if (item.notes) {
          lines.push('    → 提示：' + item.notes);
        }
      });

      lines.push('');
    });

    // 底部
    lines.push('───────────────');
    lines.push('生成时间：' + data.generatedAt);
    lines.push('地址：' + community.address);

    return lines.join('\n');
  },

  /**
   * 复制文本到剪贴板
   * @param {string} text - 要复制的文本
   * @private
   */
  _copyToClipboard(text) {
    if (!text) return;

    // 优先使用 Clipboard API
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        console.log('[Checklist] 清单已复制到剪贴板');
        this._showToast('✅ 清单已复制到剪贴板');
      }).catch(() => {
        // 降级方案
        this._fallbackCopy(text);
      });
    } else {
      this._fallbackCopy(text);
    }
  },

  /**
   * 降级复制方案（使用 textarea）
   * @param {string} text - 要复制的文本
   * @private
   */
  _fallbackCopy(text) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    try {
      document.execCommand('copy');
      console.log('[Checklist] 清单已复制到剪贴板（降级方案）');
      this._showToast('✅ 清单已复制到剪贴板');
    } catch (e) {
      console.error('[Checklist] 复制失败:', e);
      this._showToast('❌ 复制失败，请手动复制');
    }
    document.body.removeChild(textarea);
  },

  // ==================== 5. 持久化存储 ====================

  /**
   * 保存清单勾选状态到 localStorage
   * @param {Object} checklistData - 清单数据
   * @private
   */
  _saveCheckState(checklistData) {
    if (!checklistData || !checklistData.community) return;

    const communityId = checklistData.community.id;
    const key = 'fengshui_checklist_' + communityId;

    // 提取所有 checkbox 项的状态
    const checkState = {};
    const sections = checklistData.sections || [];
    sections.forEach(section => {
      const items = section.items || [];
      items.forEach(item => {
        if (item.type === 'boolean') {
          checkState[section.id + '.' + item.id] = item.checked || false;
        }
      });
    });

    try {
      localStorage.setItem(key, JSON.stringify(checkState));
    } catch (e) {
      console.warn('[Checklist] 保存勾选状态失败:', e);
    }
  },

  /**
   * 从 localStorage 恢复清单勾选状态
   * @param {Object} checklistData - 清单数据
   * @private
   */
  _loadCheckState(checklistData) {
    if (!checklistData || !checklistData.community) return;

    const communityId = checklistData.community.id;
    const key = 'fengshui_checklist_' + communityId;

    let checkState = {};
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        checkState = JSON.parse(raw);
      }
    } catch (e) {
      // 解析失败时忽略
    }

    // 恢复勾选状态
    const sections = checklistData.sections || [];
    sections.forEach(section => {
      const items = section.items || [];
      items.forEach(item => {
        const stateKey = section.id + '.' + item.id;
        if (checkState.hasOwnProperty(stateKey)) {
          item.checked = checkState[stateKey];
        }
      });
    });
  },

  /**
   * 保存清单到 localStorage 历史记录
   * @param {Object} checklistData - 清单数据
   * @private
   */
  _saveToLocal(checklistData) {
    if (!checklistData && this._current) {
      checklistData = this._current;
    }
    if (!checklistData) return;

    // 先保存勾选状态
    this._saveCheckState(checklistData);

    // 保存完整清单到历史记录
    const communityId = checklistData.community.id;
    const historyKey = 'fengshui_checklist_history';

    let history = [];
    try {
      const raw = localStorage.getItem(historyKey);
      if (raw) {
        history = JSON.parse(raw);
      }
    } catch (e) {
      history = [];
    }

    // 检查是否已存在，存在则更新
    const existingIndex = history.findIndex(h => h.communityId === communityId);
    const entry = {
      communityId: communityId,
      communityName: checklistData.community.name,
      totalScore: checklistData.evaluation.totalScore,
      level: checklistData.evaluation.level,
      savedAt: this._formatDateTime(new Date()),
      // 只保存勾选状态，不保存完整清单（节省空间）
      checkedCount: this._countChecked(checklistData),
      totalCount: this._countTotal(checklistData)
    };

    if (existingIndex >= 0) {
      history[existingIndex] = entry;
    } else {
      history.push(entry);
    }

    // 限制历史记录数量
    if (history.length > 50) {
      history = history.slice(-50);
    }

    try {
      localStorage.setItem(historyKey, JSON.stringify(history));
      this._showToast('✅ 清单已保存（已完成 ' + entry.checkedCount + '/' + entry.totalCount + ' 项）');
    } catch (e) {
      console.warn('[Checklist] 保存历史记录失败:', e);
      this._showToast('❌ 保存失败，存储空间可能已满');
    }
  },

  /**
   * 统计已勾选项目数
   * @param {Object} checklistData - 清单数据
   * @returns {number}
   * @private
   */
  _countChecked(checklistData) {
    let count = 0;
    const sections = checklistData.sections || [];
    sections.forEach(section => {
      (section.items || []).forEach(item => {
        if (item.type === 'boolean' && item.checked) count++;
      });
    });
    return count;
  },

  /**
   * 统计总 checkbox 项目数
   * @param {Object} checklistData - 清单数据
   * @returns {number}
   * @private
   */
  _countTotal(checklistData) {
    let count = 0;
    const sections = checklistData.sections || [];
    sections.forEach(section => {
      (section.items || []).forEach(item => {
        if (item.type === 'boolean') count++;
      });
    });
    return count;
  },

  // ==================== 6. 辅助功能 ====================

  /**
   * 返回评估报告视图
   * @private
   */
  _goBackToReport() {
    // 保存当前勾选状态
    if (this._current) {
      this._saveCheckState(this._current);
    }

    // 触发事件让 EvaluationUI 重新显示报告
    if (window.FengShuiApp && window.FengShuiApp.events) {
      window.FengShuiApp.events.emit('checklist:back', {});
    }

    console.log('[Checklist] 返回评估报告');
  },

  /**
   * 显示 Toast 提示
   * @param {string} message - 提示文字
   * @private
   */
  _showToast(message) {
    // 移除已有 toast
    const existing = document.querySelector('.checklist-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'checklist-toast';
    toast.textContent = message;
    toast.style.cssText = `
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      background: #1f2937;
      color: #fff;
      padding: 10px 24px;
      border-radius: 8px;
      font-size: 14px;
      z-index: 10000;
      box-shadow: 0 4px 12px rgba(0,0,0,0.25);
      animation: checklist-toast-in 0.3s ease;
    `;
    document.body.appendChild(toast);

    // 3秒后自动移除
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  },

  /**
   * 获取评分 CSS 类名
   * @param {number} score - 评分
   * @returns {string}
   * @private
   */
  _getScoreClass(score) {
    if (score >= 80) return 'score-excellent';
    if (score >= 65) return 'score-good';
    if (score >= 50) return 'score-medium';
    return 'score-poor';
  },

  /**
   * HTML 转义
   * @param {string} str - 原始字符串
   * @returns {string}
   * @private
   */
  _escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  },

  /**
   * 格式化日期时间
   * @param {Date} date - 日期对象
   * @returns {string} 格式：YYYY-MM-DD HH:mm
   * @private
   */
  _formatDateTime(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const h = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    return y + '-' + m + '-' + d + ' ' + h + ':' + min;
  }
};

// ==================== 7. 事件监听与初始化 ====================

/**
 * 初始化清单模块
 * 监听 'checklist:generate' 事件，注册到全局事件总线
 */
function initChecklist() {
  if (!window.FengShuiApp || !window.FengShuiApp.events) {
    console.warn('[Checklist] 全局事件总线不可用，延迟初始化');
    // 延迟重试
    setTimeout(initChecklist, 500);
    return;
  }

  // 监听清单生成事件
  window.FengShuiApp.events.on('checklist:generate', (data) => {
    console.log('[Checklist] 收到 checklist:generate 事件', data);
    if (data && data.community && data.evaluation) {
      const checklistData = Checklist.generate(data.community, data.evaluation);
      if (checklistData) {
        Checklist.render(checklistData);
      }
    }
  });

  // 注入清单专用 CSS（非打印样式）
  _injectChecklistStyles();

  console.log('[Checklist] 清单模块初始化完成');
}

/**
 * 注入清单 UI 样式
 * @private
 */
function _injectChecklistStyles() {
  if (document.getElementById('checklist-ui-style')) return;

  const style = document.createElement('style');
  style.id = 'checklist-ui-style';
  style.textContent = `
    /* ========== 清单容器 ========== */
    .checklist-container {
      padding: 0;
      font-size: 13px;
      color: var(--color-text, #1f2937);
    }

    .checklist-header {
      text-align: center;
      padding: 12px 0 8px;
    }

    .checklist-title-row {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
    }

    .checklist-icon {
      font-size: 20px;
    }

    .checklist-title {
      font-size: 15px;
      font-weight: 700;
      color: var(--color-text, #1f2937);
    }

    .checklist-meta {
      font-size: 11px;
      color: var(--color-text-secondary, #6b7280);
      margin-top: 4px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .checklist-score.score-excellent { color: #16a34a; font-weight: 700; }
    .checklist-score.score-good { color: #22c55e; font-weight: 700; }
    .checklist-score.score-medium { color: #eab308; font-weight: 700; }
    .checklist-score.score-poor { color: #dc2626; font-weight: 700; }

    .checklist-divider {
      border: none;
      border-top: 1px solid var(--color-border, #e5e7eb);
      margin: 8px 0;
    }

    /* ========== 清单区块 ========== */
    .checklist-section {
      margin-bottom: 12px;
    }

    .checklist-section-title {
      font-size: 14px;
      font-weight: 700;
      padding: 6px 0;
      margin-bottom: 4px;
      border-bottom: 1px solid var(--color-border-light, #f3f4f6);
      color: var(--color-text, #1f2937);
    }

    /* ========== 清单项 ========== */
    .checklist-item {
      padding: 5px 0;
      border-bottom: 1px solid var(--color-border-light, #f9fafb);
    }

    .checklist-item-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      line-height: 1.5;
    }

    .checklist-item-prefix {
      color: var(--color-text-secondary, #6b7280);
      font-size: 12px;
      flex-shrink: 0;
      margin-top: 1px;
    }

    .checklist-item-question {
      flex: 1;
      font-size: 13px;
      color: var(--color-text, #1f2937);
    }

    .checklist-item-critical {
      font-size: 11px;
      color: #dc2626;
      font-weight: 600;
      flex-shrink: 0;
      background: #fef2f2;
      padding: 1px 6px;
      border-radius: 3px;
    }

    .checklist-item-notes {
      padding-left: 28px;
      margin-top: 2px;
      font-size: 12px;
      line-height: 1.5;
    }

    .checklist-item-personalized {
      color: #d97706;
      font-weight: 500;
    }

    .checklist-item-default-note {
      color: var(--color-text-muted, #9ca3af);
    }

    /* ========== 自定义 Checkbox ========== */
    .checklist-checkbox-label {
      display: flex;
      align-items: center;
      cursor: pointer;
      flex-shrink: 0;
      margin-top: 2px;
    }

    .checklist-checkbox {
      display: none;
    }

    .checklist-checkbox-custom {
      display: inline-block;
      width: 16px;
      height: 16px;
      border: 2px solid var(--color-border, #d1d5db);
      border-radius: 3px;
      position: relative;
      transition: all 0.15s ease;
      background: #fff;
    }

    .checklist-checkbox:checked + .checklist-checkbox-custom {
      background: #16a34a;
      border-color: #16a34a;
    }

    .checklist-checkbox:checked + .checklist-checkbox-custom::after {
      content: '';
      position: absolute;
      left: 3px;
      top: 0px;
      width: 5px;
      height: 9px;
      border: solid #fff;
      border-width: 0 2px 2px 0;
      transform: rotate(45deg);
    }

    .checklist-checkbox-label:hover .checklist-checkbox-custom {
      border-color: #16a34a;
    }

    /* ========== 操作按钮区 ========== */
    .checklist-actions {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
      padding: 8px 0;
    }

    .checklist-btn {
      flex: 1;
      min-width: 70px;
      font-size: 12px;
      padding: 7px 8px;
      white-space: nowrap;
    }

    /* ========== Toast 动画 ========== */
    @keyframes checklist-toast-in {
      from {
        opacity: 0;
        transform: translateX(-50%) translateY(10px);
      }
      to {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }
    }
  `;
  document.head.appendChild(style);
}

// ==================== 全局导出 ====================

/** 全局现场验证清单模块对象 */
window.Checklist = Checklist;

// 页面加载完成后初始化
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initChecklist);
} else {
  // DOM 已就绪，延迟初始化等待其他模块
  setTimeout(initChecklist, 200);
}

console.log('[Checklist] 现场验证清单模块已加载');