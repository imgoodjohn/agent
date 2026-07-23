# AI模块优化 - 更新说明

## ✅ 已优化功能

### 1. 自定义 OpenAI 兼容端点
- **AIConfig** 新增 `customEndpoint` 字段
- 支持 provider 类型：`ollama` | `openai` | `custom`
- 可配置任何 OpenAI API 兼容的端点（如 Azure OpenAI, 本地部署等）

**配置示例：**
```sql
INSERT INTO ai_configs (provider, purpose, model_name, api_key, custom_endpoint, is_active)
VALUES ('custom', 'chat', 'gpt-4o-mini', 'sk-xxx', 'https://api.your-service.com/v1/chat/completions', true);
```

### 2. 手动指定语言
- 聊天和语音接口新增可选 `language` 参数
- 支持手动指定客户语言，跳过自动检测
- 适用场景：已知客户语言、提高响应速度

**API 示例：**
```typescript
POST /api/ai/chat
{
  "customerId": "xxx",
  "message": "Hello",
  "language": "en"  // 手动指定英语
}
```

### 3. 多关键词商品搜索（类RAG效果）
- 支持空格或逗号分隔的多关键词搜索
- 实现相关度评分算法（模拟向量相似度）
- 自动注入客户最近关注的产品类型作为上下文
- 评分机制：
  - 关键词匹配：+10分/个
  - 上下文类别匹配：+20分
  - 指定类别匹配：+15分

**示例：**
```typescript
// 客户搜索 "red cotton shirt"
// 系统自动：
// 1. 分词：["red", "cotton", "shirt"]
// 2. 多关键词搜索
// 3. 注入上下文：客户最近浏览过的产品类别
// 4. 按相关度排序返回
```

### 4. WhatsApp 语音消息集成
**新增服务：** `WhatsAppMediaService`
- 从 WhatsApp webhook 获取 `mediaId`
- 调用 Graph API 获取下载URL（5分钟有效期）
- 自动下载音频文件
- 保存到本地供客服播放

**流程：**
```
1. WhatsApp webhook → mediaId
2. GET /{mediaId} → 获取下载URL
3. 下载音频文件 → Buffer
4. 保存到 /uploads/audio/{mediaId}_{timestamp}.ogg
5. 返回 audioUrl 给客服端
```

**新增端点：**
```typescript
POST /api/ai/whatsapp/voice
{
  "customerId": "xxx",
  "mediaId": "whatsapp_media_id_here",
  "language": "en" // 可选
}

响应：
{
  "conversationId": "yyy",
  "transcription": "I want to check my order",
  "audioUrl": "/uploads/audio/xxx_123456.ogg", // 客服可播放
  "message": { ... },
  "language": "en"
}
```

### 5. 客服听语音消息
- 语音消息保存 `audioUrl` 字段
- 客服端可通过 URL 播放客户原始语音
- 静态文件服务：`GET /uploads/audio/{filename}`

### 6. LLM 结构化输出
**新增 `structuredOutput` 字段：**
```typescript
{
  "originalText": "原始语言回复",
  "chineseTranslation": "中文翻译（仅供客服显示）",
  "toolCalls": [...], // 执行的工具调用
  "metadata": {
    "contextTags": ["shirts", "shoes"], // 上下文产品类别
    "iterations": 2, // Tool Call Loop 迭代次数
    "duration": 1234 // 处理耗时(ms)
  }
}
```

### 7. 产品类型上下文
- 自动提取客户最近订单的产品类别
- 注入到系统提示中
- 商品搜索时自动带上上下文标签
- 优先匹配客户感兴趣的类别

**实现：**
```typescript
// 获取客户最近5个订单的产品类别
const contextTags = ["shirts", "shoes", "accessories"];

// 搜索时自动注入
toolExecutor.searchProducts({
  query: "red cotton",
  contextTags: contextTags
});
```

## 📊 数据库变更

### AIConfig 表
```sql
ALTER TABLE ai_configs ADD COLUMN custom_endpoint VARCHAR(255);
ALTER TABLE ai_configs MODIFY COLUMN provider VARCHAR(20); -- 支持 'custom'
```

### IntegrationConfig 表（新增）
```sql
CREATE TABLE integration_configs (
  id UUID PRIMARY KEY,
  provider VARCHAR(50), -- whatsapp, meta_ads
  access_token TEXT,
  refresh_token TEXT,
  phone_number_id VARCHAR(100),
  business_account_id VARCHAR(100),
  webhook_secret VARCHAR(255),
  config JSONB,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_integration_provider ON integration_configs(provider);
CREATE INDEX idx_integration_active ON integration_configs(is_active);
```

### Customer 表
```sql
ALTER TABLE customers ADD COLUMN name VARCHAR(100);
```

## 🔧 配置说明

### WhatsApp 配置
```sql
INSERT INTO integration_configs (provider, access_token, phone_number_id, business_account_id, is_active)
VALUES (
  'whatsapp',
  'EAAG...', -- Meta 访问令牌
  '123456789', -- WhatsApp 电话号码ID
  '987654321', -- 商业账户ID
  true
);
```

### 自定义 AI 端点配置
```sql
-- Azure OpenAI
INSERT INTO ai_configs (provider, purpose, model_name, api_key, custom_endpoint, is_active)
VALUES (
  'custom',
  'chat',
  'gpt-4',
  'your-azure-key',
  'https://your-resource.openai.azure.com/openai/deployments/gpt-4/chat/completions?api-version=2024-02-15-preview',
  true
);

-- 本地 LLM 服务
INSERT INTO ai_configs (provider, purpose, model_name, api_key, custom_endpoint, is_active)
VALUES (
  'custom',
  'chat',
  'llama-3.1-70b',
  'local-key',
  'http://localhost:8000/v1/chat/completions',
  true
);
```

## 📁 新增文件

```
src/
└── services/
    └── whatsapp/
        └── mediaService.ts  (110行)

uploads/
└── audio/               (语音文件存储目录)
```

## 🎯 API 变更

### 1. POST /api/ai/chat
**新增参数：**
- `language?: string` - 手动指定语言

**新增响应字段：**
- `structuredOutput` - 结构化输出

### 2. POST /api/ai/voice  
**新增参数：**
- `language?: string` - 手动指定语言

### 3. POST /api/ai/whatsapp/voice（新）
处理 WhatsApp webhook 的语音消息

**请求：**
```typescript
{
  "customerId": "string",
  "mediaId": "string", // WhatsApp media ID
  "conversationId": "string?",
  "language": "string?"
}
```

**响应：**
```typescript
{
  "status": "success",
  "data": {
    "conversationId": "string",
    "transcription": "string",
    "audioUrl": "string", // 客服播放URL
    "message": {...},
    "language": "string",
    "structuredOutput": {...}
  }
}
```

### 4. GET /uploads/audio/:filename（新）
静态文件服务，返回音频文件供客服播放

## 🌟 使用场景

### 场景1：客户发送语音消息
```
1. WhatsApp webhook → mediaId: "wa_xxx"
2. POST /api/ai/whatsapp/voice
3. 系统下载音频 → Whisper转录 → LLM处理
4. 返回：
   - transcription: "I want to buy a red shirt"
   - audioUrl: "/uploads/audio/wa_xxx_123.ogg"
   - message: AI回复（英语）
   - contentZh: "我想买一件红色衬衫"（给客服看）
```

### 场景2：多关键词商品搜索
```
客户："我想要红色棉质短袖衬衫"

系统处理：
1. 分词：["红色", "棉质", "短袖", "衬衫"]
2. 查询数据库（多关键词匹配）
3. 注入上下文：客户最近浏览 ["衬衫", "裤子"]
4. 计算相关度得分
5. 返回排序后的商品列表
```

### 场景3：客服界面显示
```
客户消息（阿拉伯语）：
- 原文："أريد شراء قميص أحمر"
- 播放按钮：点击播放 /uploads/audio/xxx.ogg

AI回复：
- 原文（阿拉伯语）："وجدت 5 قمصان حمراء..."
- 中文翻译："我找到了5件红色衬衫..."（仅显示给客服）

客服看到：
- 客户说了什么（中文翻译）
- 可播放原始语音
- AI如何回复（双语显示）
```

## 🚀 性能优化

1. **语言检测优化**
   - 支持手动指定，跳过检测步骤
   - 减少API调用次数

2. **商品搜索优化**
   - 多关键词并行匹配
   - 相关度评分排序
   - 上下文优先级

3. **音频处理**
   - 异步下载和转录
   - 本地缓存音频文件
   - 5分钟内重复mediaId使用缓存

## 📝 待实现功能

1. **订单外部系统集成**
   - 创建订单后调用外部API
   - 支持CRUD webhook
   - 状态同步

2. **真正的RAG向量搜索**
   - 集成 Qdrant/Chroma
   - Embedding 向量化
   - 语义搜索

3. **音频文件清理**
   - 定时清理过期音频
   - 压缩存储优化

## 🔍 测试建议

```bash
# 测试多关键词搜索
curl -X POST http://localhost:3000/api/ai/chat \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "customerId": "xxx",
    "message": "red cotton shirt",
    "language": "en"
  }'

# 测试 WhatsApp 语音
curl -X POST http://localhost:3000/api/ai/whatsapp/voice \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "customerId": "xxx",
    "mediaId": "wa_media_id_here"
  }'

# 播放音频
open http://localhost:3000/uploads/audio/wa_xxx_123.ogg
```

## 📚 相关文档

- [WhatsApp Cloud API - Media Messages](https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media)
- [OpenAI API Compatibility](https://platform.openai.com/docs/api-reference)
- [Whisper Model](https://github.com/openai/whisper)
