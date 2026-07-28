# 缓存优化说明

## 1. 应用层缓存

### NodeCache
- 文件：`src/services/cache.service.ts`
- 用途：缓存 SKU 列表、AI 配置、产品标签等短生命周期数据。
- 默认 TTL：SKU 列表 60 秒，AI 配置由 `AIService` 自身缓存 60 秒。

### 缓存键规范
- `cacheKey(prefix, params)` 使用 JSON 序列化参数，避免冲突。
- 更新数据后调用 `invalidate(key)` 清除对应缓存。

## 2. 数据库层优化

### 索引
- `customers.tags` GIN 索引，支持标签数组快速筛选。
- `products` 表 `product_fulltext_vector` 不可变函数 + GIN 索引，加速 `search_products`。
- `conversations.lastMessageAt` / `lastCustomerMessageAt` 索引，加速收件箱排序和 24h 窗口判断。

### Prisma 连接池
- 默认连接数 20，可在 `.env` 设置 `DATABASE_CONNECTION_LIMIT`。
- 语句超时可设置 `DATABASE_STATEMENT_TIMEOUT`（默认 30s）。

## 3. LLM Prefix Cache

- `system` 提示只包含静态规则，不包含客户/订单/知识库动态内容。
- 动态上下文放到 assistant 消息，且顶部加 `[Internal request context]` 标记，避免与历史消息混淆。
- 静态规则足够长时，OpenAI 等服务商更容易命中 prefix cache。

## 4. 队列与并发

- `WhatsAppQueue` 默认并发 10，可通过 `WHATSAPP_QUEUE_CONCURRENCY` 调整。
- 5 秒合并窗口 `WHATSAPP_MESSAGE_MERGE_WINDOW_MS` 让同一手机号的多条消息批量处理。
- 消息队列在 1500 条并发压测中 8 秒完成、0 失败。

## 5. 生产扩展建议

- 使用 PM2 / Docker Compose 多实例横向扩展。
- 引入 Redis 共享会话锁、消息队列状态和工作流调度。
- 对 `KnowledgeBaseChunk.embedding` 使用 `pgvector` HNSW 索引（数据量大后创建）。
