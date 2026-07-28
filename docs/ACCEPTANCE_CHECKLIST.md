# 全套验收清单

## 一、基础功能

- [x] 邮箱 + 密码注册登录
- [x] 首个注册用户自动成为 admin
- [x] admin / agent 角色权限区分
- [x] Docker / Docker Compose 可部署
- [x] 单端口 Express 托管前端
- [x] 环境变量可配置数据库、AI、Meta、SMTP

## 二、WhatsApp / 收件箱

- [x] WhatsApp webhook 接收消息
- [x] 24h 窗口管控（自由消息 + 模板消息）
- [x] 同一客户长期共用一个会话
- [x] 实时 WebSocket 通知 + 顶部铃铛
- [x] 人工接管 / 切回 AI
- [x] 会话状态筛选：未读 / 处理中 / 已关闭
- [x] 消息文字 + 语音 + 图片存档

## 三、AI 对话

- [x] 多语种自动识别与回复
- [x] 双语展示（客户语言 + 中文释义）
- [x] 语音转写 / 图像解析
- [x] 产品搜索 + 自动发产品图
- [x] 模糊/议价/投诉自动转人工
- [x] 多轮对话上下文保留
- [x] 客户记忆工具
- [x] Prompt Cache 规范（system 静态 + assistant 动态）

## 四、订单与建单

- [x] AI `create_order` 工具
- [x] 订单类型 `sale` / `appointment` / `delivery`
- [x] `delivery` 必须填写收货地址
- [x] `appointment` 必须填写预约时间
- [x] 同一天同一客户同一 SKU 待处理订单去重
- [x] 订单状态变更触发工作流
- [x] 外部订单系统回调接口

## 五、客户与标签

- [x] 客户列表 / 搜索 / 标签筛选
- [x] 客户详情：基础信息、订单、会话、记忆
- [x] 双 SKU 标签（永久 `sku:` + 临时 `sessionSkus`）
- [x] 意向标签自动提取
- [x] 中文标签名自动转拼音 key
- [x] AI 上下文只保留客户姓名，不泄露电话/邮箱/记忆

## 六、工作流

- [x] 8 种触发器
- [x] 条件分支（all/any 嵌套）
- [x] 延时等待
- [x] 模板消息变量
- [x] 添加/移除标签
- [x] Webhook 通知
- [x] 可视化 React Flow 画布
- [x] 执行日志详情抽屉

## 七、Meta 广告

- [x] 广告账户管理
- [x] Campaign / Adset 同步
- [x] 花费 / 展示 / 点击 / 转化指标
- [x] 预算规则：阈值 + 启停/增减预算
- [x] 定时同步 cron

## 八、健康与压测

- [x] `/health` 100 并发通过
- [x] 1500 条 WhatsApp 消息并发压测通过（8s / 0 失败）
- [x] WhatsApp 健康检查 + 5 分钟邮件告警
- [x] 故障日志留存 + 手动触发接口

## 九、文档

- [x] 部署手册 `docs/DEPLOYMENT.md`
- [x] 后台操作文档 `docs/ADMIN_GUIDE.md`
- [x] 五大 API 对接说明 `docs/API_INTEGRATION.md`
- [x] 监控模块使用文档 `docs/MONITORING.md`
- [x] 大模型/语音 API 配置教程 `docs/AI_VOICE_CONFIG.md`
- [x] 缓存优化说明 `docs/CACHE_OPTIMIZATION.md`
- [x] 压测报告 `docs/LOAD_TEST_REPORT.md`
- [x] API 故障监控测试报告 `docs/HEALTH_MONITOR_TEST_REPORT.md`
- [x] 需求合规矩阵 `docs/COMPLIANCE.md`
- [x] 验收清单 `docs/ACCEPTANCE_CHECKLIST.md`

## 十、仍需补充（依赖外部条件）

- [ ] 固定产品图床 `/home/product_img` 并配置公开静态链接
- [ ] 外部原有订单系统 API 字段映射与双向同步
- [ ] 生产环境域名 + SSL + 反向代理
- [ ] 每日广告日报 / 线索日报邮件定时发送
- [ ] Redis 共享状态（多实例横向扩展）
