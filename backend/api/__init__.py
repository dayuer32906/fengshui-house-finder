"""
api - FastAPI 路由层

V6.2 阶段：薄路由层，参数校验后直接调用 service。
每个模块只暴露端点，不写业务逻辑（业务逻辑在 services/）。
"""
