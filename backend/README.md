# 风水找房 - 后端服务（V6.2）

> FastAPI 后端，统一封装高德 POI 数据源 + 内存缓存 + 评估持久化。
> V6.1 阶段：仅占位；V6.2 阶段：完整骨架 + 26 个测试用例 + 端到端冒烟通过。

## 目录结构

```
backend/
├── __init__.py
├── main.py                # FastAPI 应用入口
├── interfaces.py          # 抽象接口（IDataSource / IDataService / 数据模型）
├── requirements.txt       # Python 依赖
├── api/                   # 路由层（薄层）
│   ├── health.py          # GET /api/health
│   ├── poi.py             # POST /api/poi/search
│   ├── evaluations.py     # POST/GET /api/evaluations
│   └── dependencies.py    # 依赖注入
├── services/              # 业务服务层
│   └── amap_service.py    # AmapDataSource + InMemoryDataService + CacheService
├── data/                  # 数据访问层
│   └── amap_client.py     # 高德 REST 客户端
└── tests/
    └── test_api_v62.py    # 26 个 pytest 用例
```

## 已注册路由

| 方法 | 路径 | 用途 |
|------|------|------|
| GET | /api/health | 健康检查（200 正常 / 503 缺 Key） |
| POST | /api/poi/search | 转发高德 V5/place/around 搜索 |
| POST | /api/evaluations | 保存风水评估结果 |
| GET | /api/evaluations/{cid} | 获取指定小区的评估结果 |
| GET | /docs | Swagger UI（FastAPI 自带） |
| GET | /openapi.json | OpenAPI Schema（FastAPI 自带） |

## 启动

```bash
# 1. 安装依赖
pip install -r backend/requirements.txt

# 2. （可选）设置高德 API Key
export AMAP_API_KEY=48b24d29aae5e3a097296f8ebfbf1f68
# Windows PowerShell: $env:AMAP_API_KEY="48b24d29aae5e3a097296f8ebfbf1f68"

# 3. 启动后端（8766 端口）
python -m uvicorn backend.main:app --port 8766

# 4. 启动前端（8765 端口，新终端）
python server.py

# 5. 浏览器打开 http://localhost:8765
# 6. 浏览器打开 http://localhost:8766/docs 查看 Swagger
```

## 测试

```bash
# 全量 26 个用例，3 遍连跑全绿
python -m pytest backend/tests/test_api_v62.py -v
```

## V6.2 vs V6.3 路线图

| 版本 | 工作 | 状态 |
|------|------|------|
| V6.0 | 占位 + 接口定义 | ✅ |
| V6.1 | POIService 前端抽象层 | ✅ |
| V6.2 | FastAPI 骨架 + 内存数据服务 | ✅ 当前 |
| V6.3 | SQLite 持久层 + 收藏夹 | ⏳ 计划 |
| V6.4 | 风水评估器后端化 | ⏳ 计划 |
| V7.x | 管理后台 | ⏳ 计划 |

## 凭据

- 前端 API Key（高德 Web 端 JS API）：`48b24d29aae5e3a097296f8ebfbf1f68`（仅浏览器端使用）
- 前端安全密钥：`b852494ed009e36a5f919cc8588af584`（仅浏览器端使用）
- 后端 AMAP_API_KEY：通过环境变量注入（推荐用 Web 服务 Key 而非 JS API Key）
