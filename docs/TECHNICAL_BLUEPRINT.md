# WhatsApp AI 客服系统 - 技术蓝图

## 1. 技术选型

### 前端
- **框架**: React 18 + TypeScript
- **UI 库**: Ant Design 5.x（严格遵循设计规范）
- **状态管理**: Zustand / Redux Toolkit
- **路由**: React Router v6
- **请求**: Axios + React Query
- **实时通信**: Socket.io Client
- **国际化**: react-i18next（严格遵循 R12：禁止硬编码文本）

### 后端
- **框架**: Node.js + Express.js + TypeScript（已完成）
- **数据库**: PostgreSQL + Prisma ORM（已完成）
- **认证**: JWT + bcrypt + 2FA（已完成）
- **消息队列**: Bull (Redis)
- **实时通信**: Socket.io
- **国际化**: i18next + i18next-fs-backend（已完成，EN/ZH/ES/AR）

### AI 集成
- **主 AI**: OpenAI SDK（云端或私有化 OpenAI 兼容端点）
- **备用 AI**: 无（全部走 OpenAI 兼容协议，凭据后台可配置）
- **语音转文字**: OpenAI Whisper API（通过 OpenAI SDK）
- **翻译**: 独立 LLM 上下文（通过 OpenAI SDK，语言由 AI 根据输入自动判断输出）
- **凭据管理**: AiConfig / SystemConfig / ExternalApiConfig 后台配置表

### 第三方 API
- **WhatsApp**: Meta WhatsApp Cloud API
- **广告数据**: Meta Graph API (Marketing API)

## 2. LLM 处理流程设计

### 完整消息处理流程

```
客户消息（文字/语音，任意语言）
    ↓
┌──────────────────────────────────┐
│  步骤1: 语音转文字（如果需要）    │
│  - 仅针对语音消息                │
│  - Whisper: 语音 → 文字          │
│  - 保持客户原始语言               │
└──────────────────────────────────┘
    ↓
  客户原始语言文本
    ↓
┌──────────────────────────────────┐
│  步骤2: LLM 智能处理              │
│  输入: 客户原始语言文本           │
│  处理:                           │
│  - 理解用户意图                  │
│  - Tool Call Loop 执行           │
│    * 查询产品信息                │
│    * 查询订单状态                │
│    * 搜索知识库                  │
│  - 生成回复（客户语言）          │
│  - Schema 约束输出格式           │
└──────────────────────────────────┘
    ↓
  客户语言回复（JSON Schema 格式）
    ↓
┌──────────────────────────────────┐
│  步骤3: 翻译给客服显示            │
│  - 翻译成中文                    │
│  - 仅用于客服界面显示            │
│  - 客户收到的仍是原语言回复       │
└──────────────────────────────────┘
    ↓
┌─────────────┬─────────────┐
│ 发给客户     │ 客服界面显示 │
│ (原语言)     │ (中文翻译)   │
└─────────────┴─────────────┘
    ↓             ↓
分批发送      实时显示
(0.5-2秒间隔)
```

### Tool Call Loop 设计

LLM 可以调用以下工具：

```javascript
const tools = [
  {
    name: "search_products",
    description: "多关键词搜索产品信息；若本地数据库无匹配可调用外部产品搜索 API",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词，空格/逗号分隔多关键词" },
        category: { type: "string", description: "类别过滤（可选）" },
        limit: { type: "number", description: "返回数量", default: 5 },
        use_external: { type: "boolean", description: "是否允许调用外部 API", default: false }
      },
      required: ["query"]
    }
  },
  {
    name: "check_order_status",
    description: "查询订单状态",
    parameters: {
      type: "object",
      properties: {
        order_id: { type: "string", description: "订单ID" },
        phone_number: { type: "string", description: "客户手机号" }
      },
      required: ["order_id"]
    }
  },
  {
    name: "create_order",
    description: "为客户创建订单（仅当客户明确确认后调用）",
    parameters: {
      type: "object",
      properties: {
        customer_id: { type: "string" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              product_id: { type: "string" },
              quantity: { type: "number" }
            },
            required: ["product_id", "quantity"]
          }
        }
      },
      required: ["customer_id", "items"]
    }
  },
  {
    name: "add_customer_tag",
    description: "给客户添加标签",
    parameters: {
      type: "object",
      properties: {
        customer_id: { type: "string" },
        tag: { type: "string", description: "标签名称" }
      },
      required: ["customer_id", "tag"]
    }
  },
  {
    name: "update_customer_tag",
    description: "更新客户标签（替换为新的标签名）",
    parameters: {
      type: "object",
      properties: {
        customer_id: { type: "string" },
        old_tag: { type: "string" },
        new_tag: { type: "string" }
      },
      required: ["customer_id", "old_tag", "new_tag"]
    }
  },
  {
    name: "delete_customer_tag",
    description: "删除客户标签",
    parameters: {
      type: "object",
      properties: {
        customer_id: { type: "string" },
        tag: { type: "string" }
      },
      required: ["customer_id", "tag"]
    }
  },
  {
    name: "list_customer_tags",
    description: "列出当前客户所有标签（去重）",
    parameters: {
      type: "object",
      properties: {
        customer_id: { type: "string" }
      },
      required: ["customer_id"]
    }
  },
  {
    name: "list_product_tags",
    description: "列出数据库中所有产品标签并去重",
    parameters: {
      type: "object",
      properties: {}
    }
  },
  {
    name: "search_external_network",
    description: "调用外部网络搜索 API 获取实时信息（产品、价格、库存等）",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词" },
        limit: { type: "number", default: 5 }
      },
      required: ["query"]
    }
  }
];
```

**注**：`search_knowledge_base`（RAG）暂缓实现，不在当前 Tool Call 列表中。

### LLM 输出 Schema 定义

```typescript
// 消息回复 Schema
interface MessageResponse {
  messages: string[];           // 2-4条短消息
  language: string;             // 检测到的客户语言 (en/zh/ar/es)
  intent: string;               // 用户意图分类
  confidence: number;           // 置信度 0-1
  suggested_tags?: string[];    // 建议的标签
  requires_human?: boolean;     // 是否需要人工介入
  context_update?: Record<string, any>; // 更新的上下文信息
}

// Tool Call 结果 Schema
interface ToolCallResult {
  tool_name: string;
  success: boolean;
  result: any;
  error?: string;
}

// 完整的 LLM 响应 Schema
interface LLMResponse {
  response: MessageResponse;
  tool_calls?: ToolCallResult[];
  processing_time_ms: number;
}
```

### 提示词设计原则

**系统提示词（System Prompt）**:
```
You are a professional customer service AI assistant named 小智.

CRITICAL RULES:
1. **Language Detection**: Automatically detect the customer's language and respond in THE SAME LANGUAGE
2. **Tool Usage**: When you need information, use the available tools (search_products, check_order_status, create_order, add_customer_tag, update_customer_tag, delete_customer_tag, list_customer_tags, list_product_tags, search_external_network)
3. **Response Format**: Always return responses in the specified JSON schema
4. **Message Style**: Split responses into 2-4 short, natural messages (20-50 words each)
5. **Tone**: Friendly, professional, helpful
6. **Emojis**: Use sparingly and appropriately
7. **Context Isolation**: Each conversation only carries the current customer's info
8. **No Default Tags in Prompt**: Customer tags are NOT included in the system prompt by default; use `list_customer_tags` when you need to know the tags

Available Tools:
- search_products: Find product information with multi-keyword search
- check_order_status: Check order status
- create_order: Create a new order after explicit confirmation
- add_customer_tag: Add a tag to the customer
- update_customer_tag: Rename an existing customer tag
- delete_customer_tag: Remove a tag from the customer
- list_customer_tags: List the customer's tags (use this when tags are relevant)
- list_product_tags: List all unique product tags in the database
- search_external_network: Search external product/information sources

Customer Context:
- Name: {customer_name}
- Phone: {phone_number}
- Last conversation: {last_conversation}
- Purchase history: {purchase_history}

Response Schema:
{
  "messages": ["message1", "message2", "message3"],
  "language": "en|zh|ar|es",
  "intent": "inquiry|complaint|order|other",
  "confidence": 0.95,
  "suggested_tags": ["interested", "high-value"],
  "requires_human": false,
  "context_update": {}
}
```

**示例对话（带 Tool Call）**:

```
用户 (英语): "Do you have iPhone 15 Pro in stock?"

LLM Tool Call:
{
  "tool": "search_products",
  "parameters": { "query": "iPhone 15 Pro", "limit": 3 }
}

Tool 返回:
{
  "success": true,
  "result": [
    { "id": "prod-123", "name": "iPhone 15 Pro 256GB", "stock": 5, "price": 999 },
    { "id": "prod-124", "name": "iPhone 15 Pro 512GB", "stock": 3, "price": 1199 }
  ]
}

LLM 响应:
{
  "messages": [
    "Hi! Yes, we have iPhone 15 Pro in stock! 📱",
    "We have both 256GB ($999) and 512GB ($1199) available.",
    "Which storage option would you prefer?"
  ],
  "language": "en",
  "intent": "inquiry",
  "confidence": 0.98,
  "suggested_tags": ["interested-iphone", "high-value"],
  "requires_human": false
}
```

**示例对话（阿拉伯语 + Tool Call）**:

```
用户 (阿拉伯语): "أين طلبي رقم ORD-456؟"
翻译: "Where is my order ORD-456?"

LLM Tool Call:
{
  "tool": "check_order_status",
  "parameters": { "order_id": "ORD-456" }
}

Tool 返回:
{
  "success": true,
  "result": {
    "order_id": "ORD-456",
    "status": "shipped",
    "tracking": "TRK123456",
    "estimated_delivery": "2026-07-25"
  }
}

LLM 响应:
{
  "messages": [
    "مرحباً! طلبك في الطريق 📦",
    "رقم التتبع: TRK123456",
    "التسليم المتوقع: 25 يوليو"
  ],
  "language": "ar",
  "intent": "order",
  "confidence": 0.97,
  "suggested_tags": ["order-tracking"],
  "requires_human": false
}

客服界面显示（中文翻译）:
"您好！您的订单正在运输中 📦"
"追踪号：TRK123456"
"预计送达：7月25日"
```

## 3. 数据库配置管理

### 新增配置表

```sql
-- 系统配置表
CREATE TABLE system_configs (
  id UUID PRIMARY KEY,
  key VARCHAR(100) UNIQUE NOT NULL,
  value JSON NOT NULL,
  category VARCHAR(50),
  description TEXT,
  updated_by UUID REFERENCES users(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- AI 配置表
CREATE TABLE ai_configs (
  id UUID PRIMARY KEY,
  provider VARCHAR(50) NOT NULL, -- 'openai' or 'custom'
  model_name VARCHAR(100) NOT NULL,
  api_url TEXT,
  api_key TEXT, -- 加密存储
  temperature DECIMAL(3,2) DEFAULT 0.7,
  max_tokens INT DEFAULT 1000,
  is_active BOOLEAN DEFAULT true,
  purpose VARCHAR(50), -- 'chat', 'translation', 'voice'
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- 第三方 API 配置表
CREATE TABLE integration_configs (
  id UUID PRIMARY KEY,
  service VARCHAR(50) NOT NULL, -- 'whatsapp', 'meta_ads'
  config JSON NOT NULL, -- 存储 access_token, phone_number_id 等
  webhook_secret TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- 外部 API 配置表（产品搜索、网络搜索等）
CREATE TABLE external_api_configs (
  id UUID PRIMARY KEY,
  name VARCHAR(50) UNIQUE NOT NULL,
  base_url TEXT NOT NULL,
  api_key TEXT,
  headers JSON,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- 翻译配置表（用于界面显示翻译，语言方向由 AI 根据输入自动判断）
CREATE TABLE translation_configs (
  id UUID PRIMARY KEY,
  provider VARCHAR(50), -- 'openai' or custom
  model_name VARCHAR(100),
  prompt_template TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
```

## 4. Meta WhatsApp Cloud API 集成

### 核心端点

**发送消息**:
```
POST https://graph.facebook.com/v18.0/{phone_number_id}/messages
Authorization: Bearer {access_token}

{
  "messaging_product": "whatsapp",
  "to": "{customer_phone}",
  "type": "text",
  "text": {
    "body": "消息内容"
  }
}
```

**接收 Webhook**:
```
POST /api/webhooks/whatsapp
X-Hub-Signature-256: {signature}

验证签名 → 处理消息 → 返回 200
```

### 认证流程
1. 在 Meta Business 创建 App
2. 配置 WhatsApp 产品
3. 获取 Access Token 和 Phone Number ID
4. 配置 Webhook URL 和 Verify Token
5. 订阅消息事件

## 5. 前端架构（Ant Design）

### 页面结构

```
/login              - 登录页（LoginForm）
/inbox              - 三栏实时收件箱（Ant Design Layout）
  ├─ 左侧 Sider   - 消息/会话列表（带标签与状态）
  ├─ 中间 Content - 消息详情（左侧客户消息，右侧我方/AI 消息）
  └─ 右侧 Sider   - 当前会话详细内容（客户资料、订单、标签）
/customers          - 客户管理（Table + Drawer）
/products           - 产品管理（Table + Modal）
/orders             - 订单管理（Table + Steps）
/workflows         - 工作流编辑（Flow + Form）
/settings          - 系统设置
      ├─ AI 配置（Form + Tabs）
      ├─ WhatsApp 配置（Form）
      ├─ Meta Ads 配置（Form）
      └─ 翻译配置（Form）
```

### Ant Design 组件规范

- **通知**: `message.success()` / `message.error()`
- **对话框**: `Modal.confirm()` / `Modal.info()`
- **表单**: `Form` + `Form.Item` + 验证规则
- **表格**: `Table` + 分页 + 筛选 + 排序
- **布局**: `Layout` + `Sider` + `Header` + `Content`

## 6. API 接口规范

### 新增接口

**AI 配置管理**:
```
GET    /api/configs/ai
POST   /api/configs/ai
PUT    /api/configs/ai/:id
DELETE /api/configs/ai/:id
```

**WhatsApp 集成**:
```
POST /api/webhooks/whatsapp          - 接收消息
POST /api/whatsapp/send              - 发送消息
GET  /api/whatsapp/templates         - 获取消息模板
```

**翻译服务**:
```
POST /api/translate/detect           - 检测语言
POST /api/translate/to-chinese       - 翻译成中文（仅客服界面显示）
POST /api/translate/voice-to-text    - 语音转文字（Whisper）
```

**智能回复**:
```
POST /api/ai/chat                    - 生成回复（支持 Tool Call Loop）
POST /api/ai/suggest-tags            - 智能标签建议
POST /api/ai/summarize               - 对话摘要
GET  /api/ai/tools                   - 获取可用工具列表
POST /api/ai/execute-tool            - 执行工具调用
```

**Tool Call 端点**:
```
POST /api/tools/search-products      - 多关键词搜索产品（本地数据库，可按需调用外部 API）
POST /api/tools/check-order          - 查询订单状态
POST /api/tools/create-order         - 创建订单
POST /api/tools/add-tag              - 添加客户标签
POST /api/tools/update-tag           - 更新客户标签
POST /api/tools/delete-tag           - 删除客户标签
POST /api/tools/list-tags            - 列出客户标签
POST /api/tools/list-product-tags    - 列出数据库产品标签（去重）
POST /api/tools/search-external      - 调用外部网络/产品搜索 API
```

**产品标签**:
```
GET  /api/products/tags              - 列出数据库中所有产品标签（去重）
```

## 需求对齐说明

基于最新需求，本蓝图进行以下对齐：

1. **不需要 Ollama**：所有 AI 能力统一使用 OpenAI SDK，支持官方 OpenAI 与私有化 OpenAI 兼容端点。
2. **凭据后台配置**：`AiConfig`、`SystemConfig`、`ExternalApiConfig` 等表支持在后台持久化配置，环境变量仅作为兜底。
3. **OpenAI SDK 严格按工作流调用**：`aiService.chat` 通过 `tools`/`tool_choice` 发起 Tool Call Loop，解析返回的 `tool_calls` 后按需执行本地函数。
4. **前端三栏收件箱**：`InboxPage` 使用 Ant Design `Layout` + `Sider` + `Content`，左侧会话列表（带标签/状态），中间消息详情（客户消息左、我方/AI 消息右），右侧会话详细内容。
5. **客户会话上下文隔离**：每个会话仅注入当前客户信息；系统提示词默认不带客户标签，需要时通过 `list_customer_tags` 工具获取。
6. **Tool Call 新建订单**：`create_order` 工具在客户明确确认后调用，支持批量商品项。
7. **多关键词产品搜索**：`search_products` 支持空格/逗号分隔多关键词，无本地结果时可调用外部 API。
8. **RAG 暂缓**：`search_knowledge_base` 不在当前 Tool Call 列表中，后续补充。
9. **客户标签增删改查**：新增 `add_customer_tag`、`update_customer_tag`、`delete_customer_tag`、`list_customer_tags` 工具。
10. **产品标签自动去重**：`list_product_tags` 工具与 `GET /api/products/tags` 返回数据库中产品标签的去重列表。
11. **外部 API 搜索网络**：`search_external_network` 工具通过 `ExternalApiConfig` 配置调用外部网络/产品搜索接口。

## 7. 高并发支持策略

### 消息队列架构

```
WhatsApp Webhook → Redis Queue → Worker Pool → AI 处理 → 发送回复
                       ↓
                   Bull Queue
                   - 消息处理队列
                   - 翻译队列
                   - AI 回复队列
```

### 性能优化
- **连接池**: PostgreSQL 最大 50 连接
- **Redis 缓存**: 会话上下文、客户信息、产品数据
- **负载均衡**: Nginx 反向代理，多实例部署
- **异步处理**: 所有 AI 调用异步执行
- **限流**: 每个客户每分钟最多 10 条消息

## 8. 技术风险评估

| 风险 | 影响 | 缓解方案 |
|------|------|----------|
| Meta API 变更 | 高 | 版本锁定 + 监控官方公告 + 快速适配 |
| 私有化端点性能瓶颈 | 中 | OpenAI 作为备用 + GPU 加速 + 模型优化 |
| 高并发消息堆积 | 高 | 消息队列 + 水平扩展 + 优先级队列 |
| 翻译准确性不足 | 中 | 多模型对比 + 人工审核机制 + 反馈优化 |
| 实时性要求 | 中 | WebSocket 长连接 + Redis Pub/Sub |

## 9. 验收标准

### 功能模块
- ✅ WhatsApp 消息收发正常（延迟 < 3秒）
- ✅ AI 回复准确率 > 85%
- ✅ 翻译准确率 > 90%
- ✅ 语音转文字准确率 > 95%
- ✅ 多条消息分批发送（间隔 0.5-2 秒）
- ✅ 系统配置从数据库读取

### 性能指标
- ✅ 并发 100 用户无卡顿
- ✅ 消息处理 < 5 秒（含 AI）
- ✅ API 响应时间 < 500ms（P95）
- ✅ 数据库查询 < 100ms（P95）

### 安全标准
- ✅ Webhook 签名验证
- ✅ API 密钥加密存储
- ✅ JWT 过期时间 7 天
- ✅ 2FA 强制启用

## 10. 开发计划

### Phase 1: 配置管理（1 周）
- 新增 4 个配置表
- 配置管理 API
- 配置页面（Ant Design）

### Phase 2: WhatsApp 集成（2 周）
- Webhook 接收
- 消息发送
- 签名验证
- 消息队列

### Phase 3: LLM 翻译架构（2 周）
- 语音转文字
- 语言检测
- 翻译服务
- 双上下文隔离

### Phase 4: 智能回复（2 周）
- 提示词设计
- 多条消息生成
- RAG 知识库集成
- 类人化优化

### Phase 5: 前端开发（3 周）
- Ant Design 页面
- 实时聊天界面
- 配置管理界面
- Socket.io 集成
