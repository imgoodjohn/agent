# 技术蓝图 - 快速参考

## 📋 核心设计

### LLM 处理流程
```
客户消息 → 语音转文字（如需要）→ LLM处理（客户语言）→ Tool Call Loop → 回复客户
                                                                    ↓
                                                           翻译成中文（仅客服看）
```

### 关键特性
- ✅ **直接多语言处理**：客户用什么语言，AI 就回什么语言
- ✅ **Tool Call Loop**：LLM 主动调用工具获取信息
- ✅ **Schema 输出**：结构化回复格式
- ✅ **双语显示**：客服看原文+中文翻译

## 🛠️ 可用工具

1. `search_products` - 搜索产品
2. `check_order_status` - 查询订单
3. `search_knowledge_base` - RAG 知识库
4. `create_order` - 创建订单
5. `add_customer_tag` - 添加标签

## 📊 输出格式

```json
{
  "messages": ["消息1", "消息2", "消息3"],
  "language": "en",
  "intent": "inquiry",
  "confidence": 0.95,
  "suggested_tags": ["interested"],
  "requires_human": false
}
```

## 🚀 技术栈

- **前端**: React + Ant Design + Socket.io
- **后端**: Node.js + Express + Prisma
- **AI**: Ollama (主) + OpenAI (备)
- **队列**: Bull (Redis)
- **数据库**: PostgreSQL

## 📁 文档清单

1. `TECHNICAL_BLUEPRINT.md` - 完整技术蓝图
2. `TOOL_CALL_IMPLEMENTATION.md` - Tool Call 实现代码
3. `BLUEPRINT_CHANGELOG.md` - 架构更新日志
4. `ARCHITECTURE.md` - 系统架构文档

## ✅ 测试状态

- 蓝图验证: 33/33 ✅
- 架构验证: 68/68 ✅
- 总通过率: 100%
