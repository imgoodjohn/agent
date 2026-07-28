# 五大 API 对接说明

## 1. WhatsApp Cloud API

### 前提
- 拥有 Meta 应用和 WhatsApp Business 账号。
- 配置 `whatsappAccessToken` 和 `whatsappPhoneNumberId`（后台「集成配置」页面）。

### Webhook 接入
- 注册回调 URL：`https://<你的域名>/api/webhook/whatsapp`。
- 验证令牌：`whatsappVerifyToken`（自定义并在 Meta 后台填写）。

### 主要能力
- 接收文字 / 语音 / 图片 / 文档消息。
- 发送自由消息（24h 窗口内）和模板消息（窗口关闭后）。
- 测试模式：`testMode: true` 时只记录不真正发送。

## 2. Meta Marketing / Ads API

### 前提
- 应用具备 `ads_management` 权限。
- 配置 `metaAppId`、`metaAppSecret` 和广告账户 token。

### 接入
- 后台「Meta 广告」页面添加账户。
- 调用 `POST /api/meta/sync/:id` 手动同步，或等待每小时自动同步 cron。

### 主要能力
- 同步 Campaign / Adset 基础信息、花费、展示、点击、转化。
- 按 CPL/花费/ROAS/CTR/CPC/转化数 自动启停或调整预算。

## 3. 大模型 API（OpenAI / Ollama / 自定义端点）

### 接入
- 后台「AI 配置」选择用途 `chat` / `voice` / `image` / `translation`。
- 支持 OpenAI 官方、`https://ollama.local/v1` 等 OpenAI-compatible 端点。

### 字段
- `apiKey` / `apiUrl` / `modelName` / `temperature` / `maxTokens`。
- `userPrompt` 追加业务指令；`confidenceThreshold` 控制转人工阈值。

## 4. 语音识别 / 图像解析 API

### 语音
- `voice` 用途配置可指定专用 whisper / 多模态模型。
- 真实 WhatsApp 语音通过 `MediaTranslationAgent` 调用模型转写。
- 测试时可使用 `/api/whatsapp/simulate` 的 `transcription` 字段绕过 ASR。

### 图像
- `image` 用途配置用于图片解析。
- 系统提示词强制只描述可见内容，不猜测价格、SKU。
- 图片经 `MediaTranslationAgent.describeImage` 处理后进入业务模型。

## 5. 外部订单系统双向 API

### 配置
- 后台「集成配置」填写：
  - `externalOrderBaseUrl`
  - `externalOrderAuthType`：`bearer` / `api_key` / `basic`
  - `externalOrderAuthValue`
  - `externalOrderCallbackSecret`

### 我方调用外部系统
- AI 建单时优先调用 `POST <baseUrl>/orders`。
- 建单前查重：`GET <baseUrl>/orders?phone=...&sku=...&status=active`。
- 追加备注：`PATCH <baseUrl>/orders/:id/notes`。

### 外部系统回调我方
- 回调地址：`POST /api/orders/callback`。
- 请求体：
  ```json
  {
    "ext_order_id": "外部订单 ID",
    "cs_customer_id": "我方客户 ID",
    "phone_number": "客户手机号",
    "status": "shipped",
    "secret": "externalOrderCallbackSecret"
  }
  ```
- 回调会触发 `order_status_changed` 工作流。
