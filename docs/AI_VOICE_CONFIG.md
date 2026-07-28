# 大模型 / 语音 API 配置教程

## 1. 大模型配置

### OpenAI
1. 后台「AI 配置」→「新增配置」。
2. Provider 选 `openai`。
3. 填写：
   - API Key：`sk-...`
   - 模型：`gpt-4o` / `gpt-4` / `gpt-3.5-turbo`
   - 用途：`chat`（业务回复）、`voice`（语音转写）、`image`（图像解析）、`translation`（翻译）
4. 保存后系统会缓存配置 60 秒。

### Ollama 本地离线
1. 在服务器安装 Ollama 并拉取模型，例如：
   ```bash
   ollama pull llama3
   ollama serve
   ```
2. 配置 `apiUrl` 为 `http://localhost:11434/v1`。
3. `apiKey` 可随意填（Ollama 默认不校验）。
4. 模型名填写 Ollama 模型名，例如 `llama3`。

### 自定义 OpenAI-compatible 端点
- 填写完整 base URL（以 `/v1` 结尾）。
- 如需指定 header 等高级设置，需修改 `src/services/ai/aiService.ts`。

## 2. 语音 / 图像解析配置

### 统一模型（默认）
- 如 `chat` 模型本身支持 vision / audio（如 GPT-4o），可直接在 `chat` 配置中启用 multimodal。
- `agentMode` 在 `aiConfig` 中保留 `unified`（统一模型处理所有输入）。

### 专用模型（分离）
1. 后台新增 `voice` / `image` 用途配置。
2. 将 `chat` 配置的 `agentMode` 改为 `separate`。
3. 系统会优先使用专用模型转写语音 / 解析图像，再交给 `chat` 模型生成回复。

### 测试语音
```bash
curl -X POST http://localhost:3000/api/whatsapp/simulate \
  -H "Authorization: Bearer <token>" \
  -F "phone=+8613800000001" \
  -F "transcription=你好，我想买鞋" \
  -F "audio=@test.ogg"
```

## 3. 缓存与优化

- AI 配置由 `AIService` 缓存 60 秒，降低数据库查询。
- 系统提示词保持静态，动态客户上下文放在 assistant 消息中，提高 prefix cache 命中率。
- 多模态输入按文本 / 语音 / 图片顺序排列，保证模型按序理解。
