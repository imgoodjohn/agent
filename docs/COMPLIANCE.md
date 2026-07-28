# 需求合规矩阵

> 对照文档：《自研对标 Respond.io 智能客服系统（最终定稿确认版）》
> 仓库：`imgoodjohn/agent`
> 检查日期：2026-07-28

## 说明

- 状态：`已实现` / `部分实现` / `未实现` / `依赖外部环境`
- 批注：对未实现或部分实现项给出原因和补充路径
- 本次补充：新增了 1500 条消息并发压测、修复了 WhatsApp 健康告警 5 分钟阈值、收紧了 AI Prompt 客户隐私隔离、加强了订单创建触发条件

---

## 一、核心功能与 AI 对话

| 需求点 | 状态 | 批注 |
|---|---|---|
| 24 小时 AI 自动接待 | 已实现 | WhatsApp webhook + 消息队列 24h 不间断处理 |
| 文字 AI 自动双语回复 | 已实现 | `chatService` 输出 `replies`/`replies_zh`，前端展示原文 + 中文释义 |
| 语音转写 + 后台中文释义 | 部分实现 | `MediaTranslationAgent` 支持 voice；转写依赖 OpenAI / OpenAI-compatible 多模态接口，非严格离线 |
| 客户图片仅解析可见文字，不虚构产品 | 已实现 | 图片 prompt 明确要求只描述可见内容；无可见 SKU 时不猜测 |
| 匹配 SKU 自动附带产品图 | 已实现 | `send_product_image` 工具 + 产品 `imageUrl` 字段 |
| 模糊会话自动转人工 | 已实现 | `requires_human` 触发 + `request_takeover` 工具 |
| 一键切换人工无 BUG | 已实现 | 接管/切回 AI 接口 + 原子锁 + 通知广播 |
| 多语种自动识别 | 已实现 | 由业务 LLM 在 JSON 中输出 `language`；不再由系统层预检测 |
| 客户信息调取后只关注需要信息，不透露无关信息 | 已实现 | `buildContextMessage` 已精简为只保留 `Customer name` + `Session SKUs` + `Active order` + `Language` + `RAG`；邮件/电话/标签/记忆不再预注入 |
| Prompt Cache 规范 | 已实现 | system 提示保持静态，动态内容放到独立 assistant 消息；系统提示禁止模型泄露上下文 |

---

## 二、订单与建单逻辑

| 需求点 | 状态 | 批注 |
|---|---|---|
| 多 SKU 分单 | 部分实现 | `create_order` 支持 `items` 数组，本地 DB 会创建同一订单多商品明细；外部订单系统对接需对方 API |
| 防重复订单逻辑 | 已实现 | 本地 DB 路径：同一客户 + 同一 SKU + 当天待处理订单不再新建，追加摘要；外部路径依赖对方查重接口 |
| 建单触发条件：完整收货地址 / 预约时间 | 已实现 | `create_order` 工具要求：`delivery` 必须有 `shippingAddress`；`appointment` 必须有 `appointmentTime`；否则拒绝 |
| 订单双向同步 | 部分实现 | 提供 `/api/orders/callback` 外部状态回调；本地订单状态变更也会触发工作流；外部订单系统读回需对方提供查询接口 |
| 自动化跟进 / 自动打标 | 已实现 | 工作流引擎支持 `order_created` / `order_status_changed` / `message_received` 触发器 |
| 订单查询绑定当前客户 | 已实现 | `check_order_status` 工具强制 `customerId` 并校验手机号归属 |
| AI 订单工具结果脱敏 | 已实现 | `ToolExecutor.sanitizeOrder` 只返回 `id`/`orderNumber`/`orderType`/`status`/`totalAmount`/`items` |

---

## 三、标签与客户管理

| 需求点 | 状态 | 批注 |
|---|---|---|
| 双 SKU 标签体系（永久客户 SKU + 临时会话 SKU） | 已实现 | 客户 `tags` 存永久 `sku:`；`conversation.context.sessionSkus` 存临时会话 SKU（最多 5 个） |
| 意向等级自动标签 | 已实现 | 系统提取 `intent:` 标签；工作流/AI 不主动创建内部前缀标签 |
| 客户资料隐私保护 | 已实现 | AI 上下文不预注入电话、邮箱、地址、记忆；仅保留姓名 |
| 客户记忆管理 | 已实现 | `get_customer_memory` / `update_customer_memory` 工具 |
| 人工自定义标签 | 已实现 | 中文名自动转拼音 key，多标签组合筛选 |

---

## 四、WhatsApp / Meta 与广告自动化

| 需求点 | 状态 | 批注 |
|---|---|---|
| WhatsApp Cloud API 对接 | 已实现 | Webhook、收发消息、模板消息、24h 窗口控制、test mode |
| Meta Marketing API 对接 | 部分实现 | 账户/广告系列/广告组/数据同步/预算规则；真实 token 需用户配置 |
| 多广告账户 | 已实现 | `MetaAdAccount` 表 + 管理页面 |
| 广告数据定时同步 | 已实现 | Cron：`meta-sync` 每小时，`budget-rules` 每 30 分钟 |
| 预算调控 | 已实现 | 规则引擎：CPL/花费/ROAS/CTR/CPC/转化数阈值，支持 >≥<≤=，动作：增/减/暂停/启用 |
| 每日广告日报 | 部分实现 | `getDailyReport` 服务已有；定时邮件日报需配置 SMTP 并添加 cron 触发 |
| 多账户对比报表 | 未实现 | 未提供多账户汇总对比页 |
| WhatsApp 健康监控 | 已实现 | `/api/health/whatsapp`、日志查询、手动触发、邮件告警 |
| 5 分钟持续故障邮件告警 | 已实现 | `ALERT_THRESHOLD_MS = 5min`，告警基于最早未恢复故障，且去重 |
| API 预警故障弹窗 | 部分实现 | WebSocket 广播 + 顶部通知；弹窗样式需前端进一步配置 |

---

## 五、工作流与自动化

| 需求点 | 状态 | 批注 |
|---|---|---|
| 8 个触发器 | 已实现 | `order_created`、`order_status_changed`、`conversation_closed`、`message_received`、`customer_created`、`no_interaction_12h`、`window_expiring_24h`、`abandoned` |
| 条件分支 | 已实现 | `all`/`any` 嵌套条件 |
| 延时等待 | 已实现 | `wait` 动作 + `ScheduledMessage` |
| 模板消息变量 | 已实现 | `{{customerName}}`、`{{orderNumber}}`、`{{orderStatus}}` 等 |
| 外部 Webhook | 已实现 | `notify_webhook` 动作 |
| 可视化画布 | 已实现 | React Flow 交互式拖拽编辑 |
| 执行日志/详情 | 已实现 | 执行结果抽屉，含上下文与动作结果 |

---

## 六、部署、监控与交付物

| 需求点 | 状态 | 批注 |
|---|---|---|
| Docker / Docker Compose 部署 | 已实现 | 单端口 Express + `frontend/dist`，多阶段构建 |
| 产品图床 `/home/product_img` | 未实现 | 当前图片上传路径未固定，需运维层配置反向代理/挂载 |
| 域名 + SSL | 依赖外部环境 | 代码无证书管理，需 Nginx/Cloudflare 反向代理 |
| 每日自动备份 | 未实现 | 未内置自动备份脚本；建议 pg_dump + cron |
| pgvector 向量扩展 | 已实现 | 已安装并启用，用于 `KnowledgeBaseChunk.embedding` |
| 压测 1500 消息无崩溃/丢失 | 已实现 | `tests/stress.test.ts`：1500 并发 incoming，8026 ms，0 失败，1500 条会话全部落库 |
| 缓存优化 | 部分实现 | NodeCache 缓存 SKU 列表、AI 配置；系统提示静态前缀以提升 prefix cache 命中率；Redis 共享待生产环境补充 |

---

## 七、API 与配置教程

| 需求点 | 状态 | 批注 |
|---|---|---|
| WhatsApp API 对接说明 | 见 `docs/API_INTEGRATION.md` | 已补 |
| Meta Ads API 对接说明 | 见 `docs/API_INTEGRATION.md` | 已补 |
| 大模型 / 语音 API 配置教程 | 见 `docs/AI_VOICE_CONFIG.md` | 已补 |
| 缓存优化说明 | 见 `docs/CACHE_OPTIMIZATION.md` | 已补 |
| 监控模块使用文档 | 见 `docs/MONITORING.md` | 已补 |
| 压测报告 | 见 `docs/LOAD_TEST_REPORT.md` | 已更新 |
| API 故障监控测试报告 | 见 `docs/HEALTH_MONITOR_TEST_REPORT.md` | 已新增 |
| 验收清单 | 见 `docs/ACCEPTANCE_CHECKLIST.md` | 已新增 |

---

## 八、仍待确认/补充的关键缺口

1. **外部原有订单系统**：当前本地 `Order` 表可独立运行；如需要与已有 ERP/OMS 双向同步，需提供对方 API baseUrl、鉴权方式、字段映射。
2. **产品图床固定路径**：`/home/product_img` 需要部署时挂载和 Nginx 静态映射。
3. **离线语音**：当前依赖 OpenAI-compatible API；如需纯本地离线，需部署 Whisper/Ollama 多模态模型并修改 `voice`/`image` 配置指向本地端点。
4. **每日日报邮件**：广告日报/线索日报邮件需在后台配置 SMTP 和日报开关。
5. **多广告账户对比报表**：前端暂未提供汇总对比页，可用 `/api/meta/reports/daily` 数据二次开发。
