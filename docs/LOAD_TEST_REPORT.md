# 负载测试报告

## 测试目标

验证系统在高并发请求下的 `/health` 端点响应能力。

## 测试环境

- Node.js 18
- PostgreSQL 14（本地测试库）
- 单进程 Express 服务
- 测试命令：

```bash
PORT=3000 NODE_ENV=development npx tsx src/index.ts &
LOAD_TEST_TARGET=http://localhost:3000 \
LOAD_TEST_REQUESTS=1000 \
LOAD_TEST_CONCURRENCY=200 \
node scripts/load-test.js
```

## 测试结果

| 指标 | 数值 |
|------|------|
| 总请求数 | 1000 |
| 并发数 | 200 |
| 总耗时 | 433 ms |
| RPS | 2309.47 |
| 成功 | 1000 |
| 失败 | 0 |

## 结论

系统在 `/health` 场景下可以稳定处理 200 并发、RPS 超过 2300 的请求，无错误响应。

## 优化项

- `/health` 已跳过全局限流，避免误伤健康检查。
- 产品标签列表已加入 NodeCache 内存缓存（TTL 300s）。
- 系统提示词按 `customerId:language` 缓存 60 秒，降低数据库和 LLM 前缀 token 开销。
- 后续生产环境建议使用 PM2 / Docker 多实例横向扩展，并配合 Redis 共享状态。
