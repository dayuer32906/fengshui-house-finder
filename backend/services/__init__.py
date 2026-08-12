"""
services - 业务服务层

V6.2 阶段：
- AmapDataSource: 实现 IDataSource.search_around（高德 V5/place/around）
- InMemoryDataService: 实现 IDataService（dict 持久化，V6.3 迁 SQLite）
- CacheService: TTL 内存缓存，键为 (lng,lat,radius,type)
"""
