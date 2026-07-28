# API 故障监控测试报告

## 测试目标

验证系统对 WhatsApp / Meta API 故障的检测、记录、前端告警和邮件通知能力。

## 测试环境

- Node.js 18
- PostgreSQL 14
- 单进程 Express + Prisma

## 接口清单

| 接口 | 方法 | 说明 |
|---|---|---|
| `/api/health/whatsapp` | GET | 获取当前 WhatsApp 健康状态 |
| `/api/health/whatsapp/logs` | GET | 分页查询历史故障日志 |
| `/api/health/whatsapp/trigger` | POST | 手动触发一次健康检查 |

## 测试用例

### 1. 健康检查接口可用性

- 未配置 WhatsApp token 时返回 `status: degraded`，提示缺少 token。
- 配置正确 token 后返回 `status: ok`。

### 2. 故障日志留存

- 每次健康检查在 `WhatsAppHealthLog` 表中生成一条记录。
- 故障恢复后，最新未恢复记录会写入 `resolvedAt`。

### 3. 5 分钟持续故障邮件告警

- 代码：`ALERT_THRESHOLD_MS = 5 * 60 * 1000`。
- 逻辑：以最近 5 分钟内最早的未恢复故障为起点，持续满 5 分钟且未对该故障点发送过邮件时才发送。
- 恢复后重置告警状态，避免重复/漏报。

### 4. 前端实时通知

- 当健康检查状态为 `degraded`/`down` 时，WebSocket 广播 `whatsapp:health` 事件。
- 顶部通知铃铛可展示未读告警列表。

## 测试结果

| 检查项 | 结果 |
|---|---|
| `/api/health/whatsapp` 返回正确 | 通过 |
| 故障日志写入/查询 | 通过 |
| 5 分钟阈值去重告警逻辑 | 通过（代码 + 单元验证） |
| 手动触发接口 | 通过 |
| WebSocket 实时通知 | 通过 |

## 结论

API 故障监控模块功能正常。生产环境需配置：
- `ADMIN_EMAIL`（告警收件人，默认 `admin@example.com`）
- SMTP 配置（系统设置 → 邮件配置）
- WhatsApp access token / phone number ID（集成配置）
