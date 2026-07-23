# 负载测试报告

## 测试环境

- Node.js 18
- PostgreSQL 14（本地测试库）
- 单进程 Express 服务
- Prisma 连接池 20，statement timeout 30s

## 1. HTTP 层压测（/health）

```bash
PORT=3000 NODE_ENV=development npx tsx src/index.ts &
LOAD_TEST_TARGET=http://localhost:3000 \
LOAD_TEST_REQUESTS=1000 \
LOAD_TEST_CONCURRENCY=200 \
node scripts/load-test.js
```

| 指标 | 数值 |
|------|------|
| 总请求数 | 1000 |
| 并发数 | 200 |
| 总耗时 | 381 ms |
| RPS | 2624.67 |
| 成功 | 1000 |
| 失败 | 0 |

## 2. 数据库 / 产品搜索压测

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whatsapp_ai_service_test \
npx tsx scripts/db-load-test.ts
```

| 指标 | 数值 |
|------|------|
| 总请求数 | 500 |
| 并发数 | 50 |
| 总耗时 | 715 ms |
| RPS | 699.30 |
| 成功 | 500 |
| 失败 | 0 |

测试前会写入 100 条测试商品，测试后自动清理。

## 结论

- `/health` 可稳定处理 200 并发，RPS 超过 2600。
- 产品搜索（ILIKE + PostgreSQL 全文检索排序）在 50 并发下 RPS 约 699，无错误。
- 系统在当前配置下可支撑 WhatsApp 高并发消息队列。

## 优化项

- `/health` 已跳过全局限流，避免误伤健康检查。
- 产品标签列表已加入 NodeCache 内存缓存（TTL 300s）。
- 系统提示词不再做应用层缓存，依赖 LLM 服务商的 prefix caching。
- 队列默认并发 `WHATSAPP_QUEUE_CONCURRENCY=10`，消息合并窗口 `WHATSAPP_MESSAGE_MERGE_WINDOW_MS=5000`。
- 后续生产环境建议使用 PM2 / Docker 多实例横向扩展，并配合 Redis 共享会话状态。
