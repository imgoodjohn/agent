# 监控模块使用文档

## 1. 健康检查

### 接口
- `GET /health`：服务存活。
- `GET /api/health/whatsapp`：WhatsApp API 当前状态。
- `GET /api/health/whatsapp/logs`：故障日志。
- `POST /api/health/whatsapp/trigger`：手动触发一次检查。

### 告警机制
- Cron 每分钟执行一次 `WhatsAppHealthService.runHealthCheck()`。
- 检测到非 `ok` 状态时写入 `WhatsAppHealthLog`。
- 当最早未恢复故障持续 ≥ 5 分钟，发送邮件到 `ADMIN_EMAIL`。
- 同一故障周期只发一次邮件，恢复后重置。

## 2. 日志

- 服务日志：`logger` 输出 JSON 格式，包含 `method`、`url`、`status`、`duration`。
- 错误日志：包含 `error.message`、`customerId`、`orderId` 等上下文。
- 可通过 `LOG_LEVEL` 环境变量调整。

## 3. 数据库表

| 表 | 作用 |
|---|---|
| `WhatsAppHealthLog` | WhatsApp 健康状态历史 |
| `MetaAdReport` | 广告日报数据 |
| `MetaAdCampaignInsight` | Campaign 小时/日级别指标 |
| `WorkflowExecution` | 工作流执行记录 |
| `ScheduledMessage` | 延时消息队列 |

## 4. 前端监控

- 顶部通知铃铛：新消息、人工接管、健康告警。
- 收件箱 WebSocket 实时刷新。
- 设置页可查看系统配置、定时任务状态。

## 5. 邮件配置

- 后台「邮件配置」填写 SMTP 信息。
- 健康告警、日报/线索报表邮件均使用该配置。
