# 风水找房 - 变更日志

## [V1.3] - 2026-08-10 - 修复应用打不开和显示异常问题

### 修复内容
- **修复**: `src/js/checklist.js` - CSS变量命名错误（`--color-text-primary` → `--color-text`，`--color-text-tertiary` → `--color-text-muted`，`--color-border-lighter` → `--color-border-light`），这些变量在主CSS中不存在，导致清单样式失效
- **修复**: `src/js/app.js` - `initApp()` 改为 async 函数，`FengShuiEngine.init()` 使用 await 等待，解决引擎初始化竞态条件（之前是 fire-and-forget，可能导致评估时规则未加载而崩溃）
- **修复**: `src/js/fengshui-engine.js` - 为 `degreesToTrigram()`、`checkZeroPositive()`、`determineLayoutType()`、`getRecommendationLevel()` 添加 null 检查，防止 `this.rules` 为 null 时崩溃

### 修改原因
- 用户反馈应用打不开、显示有问题
- 全面审查代码后发现 CSS 变量引用错误、JS 初始化竞态条件、缺少 null 保护等潜在崩溃点
- 通过浏览器实际测试验证所有修复效果

### 测试验证
- 启动本地 HTTP 服务器（python -m http.server 8765），通过浏览器访问 http://localhost:8765
- 页面正常加载，无 JS 错误
- 风水引擎初始化成功（规则数据 V1.0 加载完成）
- 所有 UI 元素正常显示：标题栏、API Key 配置区、操作按钮、筛选条件、小区列表、地图占位提示、底部状态栏

---

## [V1.2] - 2026-08-07 - 新增动气局和收气方筛选功能

### 变更内容
- **新增**: `index.html` 筛选区增加「动气局」下拉筛选（U型局/青龙L局/白虎L局/两仪局/四象局/八卦局）
- **新增**: `index.html` 筛选区增加「收气方」下拉筛选（东震气/东南巽气/西南坤气/北坎气-子气）
- **修改**: `src/js/app.js` - `initFilters()` 增加新筛选器监听，`renderCommunityList()` 增加动气局和零神方筛选逻辑
- **新增**: `src/js/app.js` - `getCommunityEvaluation()` 辅助函数，从缓存中查找评估数据
- **修改**: `src/js/fengshui-engine.js` - `evaluateHouse()` 返回结果中增加 `zeroPositiveCheck` 字段
- **新增**: 小区卡片上显示已评估的动气局类型和收气方标签

### 修改原因
- 用户需要按风水格局筛选小区，如专门找 U型局 + 收子气（北/坎气）的房子
- 筛选基于已完成的评估数据，未评估的小区在特定筛选条件下会被过滤

### 预期效果
- 先评估几个小区，然后通过筛选器快速定位符合特定风水格局的目标

---

## [V1.1] - 2026-08-07 - 配置高德地图 API Key

### 变更内容
- **新增**: 默认 API Key `48b24d29aae5e3a097296f8ebfbf1f68`（高德控制台「风水找房」应用 → Web端(JS API)）
- **修改**: `src/js/app.js` - 添加 `DEFAULT_API_KEY` 常量，初始化时自动加载地图
- **修改**: 应用启动时优先使用已保存的 Key，否则自动使用默认 Key 并保存到 localStorage

### 修改原因
- 用户已完成高德开放平台注册和认证（认证个人开发者：赵淑娴）
- 创建「风水找房」应用，获取 JS API Key
- 应用现在可直接打开使用，无需手动输入 API Key

### 预期效果
- 首次打开应用即可自动加载高德地图，无需手动配置

---

## [V1.0] - 2026-08-07 - 初始版本

### 功能
- 风水知识库结构化（零正神方位、动气局类型、煞气检测规则、评分模型）
- 高德地图圈选区域搜索小区
- 风水评估引擎（方位计算、零正神判断、评分计算）
- 小区周边环境分析
- 现场验证清单生成
- 评估历史记录保存