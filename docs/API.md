# WhatsApp AI 客服系统 - API 文档

## 认证

所有 API（除 `/api/auth/*` 和 `/health`）需要 Bearer Token：

```
Authorization: Bearer <JWT>
```

## 核心端点

### 认证

- `POST /api/auth/register` - 注册
- `POST /api/auth/login` - 登录

### 收件箱

- `GET /api/inbox/conversations` - 会话列表（支持 status/tags/search 过滤）
- `GET /api/inbox/conversations/:id` - 会话详情
- `POST /api/inbox/conversations/:id/status` - 更新会话状态
- `POST /api/inbox/conversations/:id/take-over` - 人工接管
- `POST /api/inbox/conversations/:id/switch-to-ai` - 切回 AI
- `POST /api/inbox/conversations/:id/note` - 添加内部备注
- `GET /api/inbox/stats` - 会话统计

### 消息

- `POST /api/messages` - 发送消息给客户
- `POST /api/messages/webhook` - WhatsApp Webhook

### AI

- `POST /api/ai/chat` - 与 AI 对话
- `POST /api/ai/voice` - 语音转文字
- `POST /api/translate/detect` - 语言检测
- `POST /api/translate` - 翻译
- `POST /api/translate/batch` - 批量翻译

### 客户与标签

- `GET /api/customers` - 客户列表（支持 `?tags=vip,electronics`）
- `POST /api/customers/search-by-tags` - 按标签搜索
- `POST /api/customers` - 创建客户
- `GET /api/customers/:id` - 客户详情
- `PATCH /api/customers/:id/tags` - 手动增删标签
- `PUT /api/customers/:id` - 更新客户

### 产品

- `GET /api/products/search` - 多关键词搜索
- `GET /api/products/tags` - 去重后的产品标签

### 订单

- `GET /api/orders` - 订单列表
- `GET /api/orders/:id` - 订单详情
- `GET /api/orders/history/:customerId` - 客户历史订单
- `POST /api/orders` - 创建订单（支持 `sale`/`appointment`/`delivery`）
- `PATCH /api/orders/:id/status` - 更新订单状态

### 工作流

- `GET /api/workflows/rules` - 工作流规则列表
- `POST /api/workflows/rules` - 创建工作流规则
- `PUT /api/workflows/rules/:id` - 更新规则
- `DELETE /api/workflows/rules/:id` - 删除规则
- `POST /api/workflows/trigger` - 手动触发
- `POST /api/workflows/run-scheduled` - 执行延时消息

### Cron / 任务日志

- `POST /api/cron/run-follow-ups` - 执行客户跟进
- `POST /api/cron/run-scheduled-messages` - 发送延时消息
- `POST /api/cron/run-meta-sync` - 同步 Meta 广告账户
- `POST /api/cron/run-budget-rules` - 应用预算规则
- `POST /api/cron/export-leads` - 导出线索 CSV
- `GET /api/cron/follow-up-logs` - 跟进日志
- `GET /api/cron/scheduled-messages` - 延时消息日志
- `GET /api/cron/lead-exports` - 线索导出日志

### Meta 广告

- `GET /api/meta/accounts` - 广告账户列表
- `POST /api/meta/accounts` - 添加账户
- `DELETE /api/meta/accounts/:id` - 删除账户
- `POST /api/meta/sync/:id` - 同步单个账户
- `POST /api/meta/sync-all` - 同步全部
- `GET /api/meta/budget-rules` - 预算规则
- `POST /api/meta/budget-rules` - 创建预算规则
- `POST /api/meta/apply-budget-rules` - 应用预算规则
- `GET /api/meta/reports/daily` - 日报聚合

### 配置

- `GET /api/settings/config` - 获取系统配置
- `PUT /api/settings/ai-config` - 更新 AI 配置
- `PUT /api/settings/integration-config` - 更新集成配置

## Tool Call

AI 通过 OpenAI SDK function calling 调用以下工具：

- `search_products(query, customerId?, category?, limit?)`
- `check_order_status(orderId?, phoneNumber?)`
- `create_order(customerId, orderType?, items?, shippingAddress?, consultedSku?, summary?, phoneNumber?, notes?)`
- `add_customer_tag(customerId, tag)`
- `update_customer_tag(customerId, oldTag, newTag)`
- `delete_customer_tag(customerId, tag)`
- `list_customer_tags(customerId)`
- `list_product_tags()`
- `search_external_network(query, limit?)`
