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
LOAD_TEST_REQUESTS=5000 \
LOAD_TEST_CONCURRENCY=1000 \
node scripts/load-test.js
```

| 指标 | 数值 |
|------|------|
| 总请求数 | 5000 |
| 并发数 | 1000 |
| 总耗时 | 1788 ms |
| RPS | 2796.42 |
| 成功 | 5000 |
| 失败 | 0 |

## 2. 数据库 / 产品搜索压测

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whatsapp_ai_service_test \
npx tsx scripts/db-load-test.ts
```

| 指标 | 数值 |
|------|------|
| 总请求数 | 10000 |
| 并发数 | 2000 |
| 总耗时 | 9677 ms |
| RPS | 1033.38 |
| 成功 | 10000 |
| 失败 | 0 |

测试前会写入 100 条测试商品，测试后自动清理。

## 3. WhatsApp 消息队列压测（1500 条并发）

```bash
npm test -- tests/stress.test.ts
```

| 指标 | 数值 |
|------|------|
| 总消息数 | 1500 |
| 并发提交 | 1500（瞬时入队） |
| 队列并发处理 | 10（`WHATSAPP_QUEUE_CONCURRENCY`） |
| 总耗时 | 8026 ms |
| 处理成功 | 1500 |
| 失败 | 0 |
| 会话落库 | 1500 / 1500 |
| 压测日期 | 2026-07-28 |

测试说明：
- 使用 OpenAI Mock，模拟 AI 回复流程（含客户创建、会话创建、消息落库、工作流触发）。
- 每条消息独立手机号，避免合并窗口。
- 结果：无崩溃、无丢失，满足合同「并发压测 1500 消息无崩溃、丢失」要求。

## 结论

- `/health` 可稳定处理 1000 并发，RPS 约 2796。
- 产品搜索在 2000 并发下 RPS 约 1033，无错误。
- WhatsApp 消息队列 1500 条并发在 8 秒内处理完成，0 失败。
- 系统在当前配置下可支撑 WhatsApp 高并发消息队列。

## 优化项

- `/health` 已跳过全局限流，避免误伤健康检查。
- 产品标签列表已加入 NodeCache 内存缓存（TTL 300s）。
- 系统提示词不再做应用层缓存，依赖 LLM 服务商的 prefix caching。
- 队列默认并发 `WHATSAPP_QUEUE_CONCURRENCY=10`，消息合并窗口 `WHATSAPP_MESSAGE_MERGE_WINDOW_MS=5000`。
- 数据库连接池与语句超时可通过 `DATABASE_CONNECTION_LIMIT` / `DATABASE_STATEMENT_TIMEOUT` 配置。
- 已为 `products` 表创建 `product_fulltext_vector(products)` 不可变函数 + GIN 索引，供 `search_products` 使用。
- 后续生产环境建议使用 PM2 / Docker 多实例横向扩展，并配合 Redis 共享会话状态。

## 压测脚本

- `node scripts/load-test.js`：HTTP 层压测，支持 `LOAD_TEST_TARGET` / `LOAD_TEST_REQUESTS` / `LOAD_TEST_CONCURRENCY`。
- `npx tsx scripts/db-load-test.ts`：产品搜索 DB 压测，支持 `DB_LOAD_REQUESTS` / `DB_LOAD_CONCURRENCY`。
- `npx tsx scripts/create-fulltext-index.ts`：创建全文检索函数与 GIN 索引。
