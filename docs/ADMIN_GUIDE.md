# 管理员操作手册

## 1. 系统配置

登录后进入 `Settings`：

- **AI 配置**：填写 OpenAI API Key、模型（如 `gpt-4o`）、自定义端点、置信度阈值。
- **集成配置**：填写 WhatsApp Access Token、Phone Number ID、Verify Token；Meta App ID / Secret。

## 2. Meta 广告

在 `Settings > Meta 广告`：

- 添加广告账户 `act_xxxx` 或纯数字 ID 及 Access Token。
- 添加预算规则：选择指标（cpl/spend/roas）、操作符（>/<）、阈值、动作（increase/decrease/pause）。
- 点击 `同步` 拉取广告数据，或依赖每小时自动同步。
- 点击 `立即应用规则` 自动调整预算。

## 3. 工作流自动化

在 `Settings > 工作流`：

- 添加规则：选择触发器、延迟分钟、动作（add_tag / send_message）。
- `send_message` 可填写普通文本或 WhatsApp 模板名 `templateName`。
- 点击 `执行延时消息` 手动发送已到期的消息。

## 4. 线索日报

系统每天 02:00 自动生成 `exports/leads-YYYY-MM-DD.csv`：

- 包含手机号、原始消息、中文翻译、SKU 标签、意向等级。
- 若配置了 SMTP，CSV 将自动邮件发送给 `ADMIN_EMAIL`。

## 5. 客户标签

- 客服可在客户详情手动添加/删除标签。
- 系统会自动根据以下行为打标签：
  - 搜索具体 SKU：`sku:<sku>`
  - 创建订单：`purchased` 等（由工作流规则决定）
  - 订单状态变更：`order:<status>`

## 6. 订单类型

- **sale**: 普通销售单
- **appointment**: 预约看货单
- **delivery**: 派送单（需填写地址）

AI 会根据对话自动判断并调用 `create_order`。
