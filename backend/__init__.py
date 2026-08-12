"""
backend - 风水找房后端包（V6.2）

按全局规则 0 的四层架构 + 规则 4「接口先行 + 零死代码」组织：
- main.py:           FastAPI 应用入口（统一前缀 /api）
- interfaces.py:     抽象接口（IDataSource / IFengShuiEvaluator / IDataService）
- api/               HTTP 路由层（薄层，参数校验 + 委托给 service 层）
- services/          业务服务层（具体实现 IDataSource / IDataService）
- data/              数据访问层（SQLite、HTTP 客户端）

V6.2 阶段目标：
  1. /api/health 可用（POIService 探测）
  2. /api/poi/search 转发高德 V5/place/around，替代前端直连
  3. /api/communities 与 /api/evaluations 端到端打通
  4. 内存缓存（V6.2 阶段无需 SQLite 持久层；先用内存 dict）
"""
