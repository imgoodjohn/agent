# AI模块最终优化总结

## ✅ 完成的优化

### 1. 移除不必要的 isOnline 字段
**原因：** 客服都在线，不需要单独的在线状态管理
- ❌ 删除 User 表的 `isOnline` 字段
- ❌ 删除 WebSocket 中的在线状态管理逻辑
- ✅ 简化系统架构

### 2. LLM 直接生成双语输出
**原因：** 避免额外的翻译 API 调用，提高效率
- ❌ 删除 `translate()` 方法和端点
- ✅ LLM 在一次调用中同时输出原文和中文翻译
- ✅ 系统提示要求 JSON 格式：
```json
{
  "message": "客户语言的回复",
  "message_zh": "中文翻译（仅供客服显示）",
  "intent": "question|purchase|complaint|inquiry",
  "confidence": 0.0-1.0,
  "suggested_tags": ["tag1"],
  "requires_human": false
}
```

### 3. 语音转文字返回置信度
**实现：**
- ✅ `voiceToText()` 返回 `{ text: string; confidence: number }`
- ✅ OpenAI Whisper: 使用 `verbose_json` 格式，计算平均置信度
- ✅ Ollama Whisper: 使用响应中的 confidence 或默认 0.85

**示例：**
```typescript
const { text, confidence } = await aiService.voiceToText(buffer, mimeType);
// text: "I want to buy a shirt"
// confidence: 0.92
```

### 4. 置信度阈值自动标记人工接管
**配置：**
- ✅ AIConfig 表新增 `confidenceThreshold` 字段（默认 0.7）
- ✅ 语音转文字置信度 < 阈值 → 标记人工
- ✅ LLM 回复置信度 < 阈值 → 标记人工
- ✅ 两者任一置信度低都触发人工接管

**逻辑：**
```typescript
// 检查语音转文字置信度
if (transcriptionConfidence < confidenceThreshold) {
  return {
    requiresHuman: true,
    confidence: transcriptionConfidence,
    contentZh: '[转录置信度过低，建议人工处理]'
  };
}

// 检查LLM回复置信度
const requiresHuman = parsedResponse.requires_human ||
                      (parsedResponse.confidence < confidenceThreshold);
```

### 5. 状态更新实时推送
**实现：**
- ✅ 置信度过低时实时推送 WebSocket 事件
- ✅ 推送内容包含：
  - 状态变更：`processing`
  - 原因：`low_confidence`
  - 置信度值：`confidence`, `transcriptionConfidence`

**示例：**
```typescript
wsService.broadcastConversationUpdate(conversationId, {
  status: 'processing',
  reason: 'low_confidence',
  confidence: 0.65,
  transcriptionConfidence: 0.58,
});
```

### 6. 简化语音消息端点
**现在只有 2 个端点：**
1. `POST /api/ai/voice` - 直接上传音频文件
2. `POST /api/ai/whatsapp/voice` - WhatsApp webhook（media ID）

❌ 删除：`/api/ai/translate`, `/api/ai/detect-language`

### 7. 明确 AI 类型
**只有 2 种用途（purpose）：**
1. **chat** - 回复生成（包含自动语言检测和双语输出）
2. **voice** - 语音转文字（Whisper）

❌ 删除：`translation` 用途（已集成到 chat 中）

### 8. 自定义 OpenAI 兼容端点
**支持：**
- ✅ `provider: 'custom'`
- ✅ `customEndpoint` 字段
- ✅ 兼容任何 OpenAI API 格式的服务

**配置示例：**
```sql
INSERT INTO ai_configs (
  provider, purpose, model_name, api_key, 
  custom_endpoint, confidence_threshold, is_active
)
VALUES (
  'custom', 'chat', 'gpt-4o-mini', 'sk-xxx',
  'https://api.your-service.com/v1/chat/completions',
  0.75, true
);
```

## 📊 数据库变更

### AIConfig 表
```sql
-- 新增字段
ALTER TABLE ai_configs ADD COLUMN custom_endpoint VARCHAR(255);
ALTER TABLE ai_configs ADD COLUMN confidence_threshold DECIMAL(3,2) DEFAULT 0.70;

-- 修改字段
ALTER TABLE ai_configs MODIFY COLUMN provider VARCHAR(20); -- 支持 'custom'
ALTER TABLE ai_configs MODIFY COLUMN purpose VARCHAR(20); -- 只有 'chat', 'voice'
```

### User 表
```sql
-- 删除字段
ALTER TABLE users DROP COLUMN is_online;
```

## 🎯 API 变更总结

### 保留的端点
1. **POST /api/ai/chat**
   - 请求：`{ customerId, message, language? }`
   - 响应：包含 `content`, `contentZh`, `confidence`, `requiresHuman`, `structuredOutput`

2. **POST /api/ai/voice**
   - 请求：FormData + `{ customerId, language? }`
   - 响应：包含 `transcription`, `transcriptionConfidence`, `audioUrl?`

3. **POST /api/ai/whatsapp/voice**
   - 请求：`{ customerId, mediaId, language? }`
   - 响应：同上 + `audioUrl`（客服播放）

### 删除的端点
- ❌ POST /api/ai/translate
- ❌ POST /api/ai/detect-language

## 🔑 核心工作流程

### 1. 文本消息处理
```
1. 客户发送："I want to buy a shirt"
2. 检测语言：en
3. LLM 生成JSON：
   {
     "message": "I found 5 shirts for you...",
     "message_zh": "我为您找到了5件衬衫...",
     "confidence": 0.89,
     "intent": "purchase"
   }
4. 如果 confidence < 0.7 → 标记人工接管
5. WebSocket 实时推送状态更新
```

### 2. 语音消息处理
```
1. WhatsApp webhook → mediaId
2. 下载音频 → Buffer
3. Whisper 转录 → { text: "...", confidence: 0.92 }
4. 如果 confidence < 0.7 → 直接返回人工接管
5. 否则继续处理文本（同上）
6. 保存 audioUrl 供客服播放
7. WebSocket 推送（如需人工接管）
```

### 3. 置信度检查
```typescript
// 两级检查
if (transcriptionConfidence < 0.7) {
  requiresHuman = true;
  reason = 'low_transcription_confidence';
}

if (llmConfidence < 0.7) {
  requiresHuman = true;
  reason = 'low_llm_confidence';
}

// 实时推送
if (requiresHuman) {
  wsService.broadcastConversationUpdate(conversationId, {
    status: 'processing',
    reason,
    confidence: llmConfidence,
    transcriptionConfidence
  });
}
```

## 📈 性能优化

1. **减少 API 调用**
   - 翻译集成到 LLM：1次调用完成双语输出
   - 节省 1 次翻译 API 调用

2. **提前终止处理**
   - 语音置信度过低直接返回
   - 避免浪费 LLM 资源

3. **实时状态推送**
   - WebSocket 即时通知客服
   - 无需轮询数据库

## 📝 配置示例

### 基础配置（Ollama）
```sql
INSERT INTO ai_configs (
  provider, purpose, model_name, api_url,
  confidence_threshold, is_active
)
VALUES
  ('ollama', 'chat', 'llama3.1:8b', 'http://localhost:11434', 0.70, true),
  ('ollama', 'voice', 'whisper', 'http://localhost:11434', 0.75, true);
```

### 高级配置（自定义端点）
```sql
INSERT INTO ai_configs (
  provider, purpose, model_name, api_key,
  custom_endpoint, confidence_threshold, is_active
)
VALUES (
  'custom', 'chat', 'gpt-4o-mini', 'sk-xxx',
  'https://your-api.com/v1/chat/completions',
  0.75, true
);
```

## ✅ 测试结果

**AI 模块测试：** 38/38 ✅ (100%)
- AIService 验证
- ToolExecutor 验证
- ChatService 验证
- AI Controller 验证
- AI Routes 验证
- 功能完整性验证

## 🎉 优化成果

1. ✅ 移除冗余功能（isOnline, 单独翻译）
2. ✅ LLM 直接生成双语输出
3. ✅ 语音转文字返回置信度
4. ✅ 置信度阈值自动标记人工接管
5. ✅ 状态更新实时推送
6. ✅ 简化端点（3个→2个AI核心端点）
7. ✅ 明确AI类型（2种用途：chat, voice）
8. ✅ 支持自定义OpenAI兼容端点
9. ✅ 所有测试通过

**下一步：** 继续 Task #3 - 实现RAG知识库集成
