# AI Implementation Logic Report

## 1. Overview

The AI layer is built on the **OpenAI SDK** and uses a single OpenAI-compatible endpoint (`https://hnd1.aihub.zeabur.ai/` in production). All credentials, model names, `audioModel`, and `imageModel` are managed in the `AiConfig` table and can be changed from the backend without code changes.

Key design choices:
- **One multimodal agent**: `ChatService` exposes a unified `processMessage` entry, plus helpers `processText`, `processVoice`, `processImageFromBuffer`, etc.
- `processMessage` merges multiple incoming messages within a configurable window. All-text batches are merged into a single prompt; batches containing voice/image/document are processed sequentially, each tagged with `[1/total]`, `[2/total]`, etc.
- `processMessage` first sends all parts to `MediaTranslationAgent` for ordered transcription/translation, then backfills the translated texts into the main Chat Agent for a single reply.
- **Audio** is first transcribed via `openai.audio.transcriptions.create` using a configurable `audioModel` (default `whisper-1`).
- **Images** are described by a vision model before being fed into the chat model.
- **Tool-call loop**: the model can call local tools repeatedly until it has enough information to produce the final reply.
- **No external network search in the customer-facing tool set**; product data only comes from the local database.
- **Prompt hardening** to prevent injection and to prevent leaking customer internal tags / contact info.
- **Content-policy fallback**: if an input triggers the provider's content filter, the agent returns a safe refusal and marks the conversation for a human.

## 2. Service Responsibilities

### 2.1 `AIService` (`src/services/ai/aiService.ts`)

- Loads an active `AiConfig` row by `purpose` (`chat` | `translation` | `voice`).
- Builds an OpenAI client with `apiKey`, `baseURL`, `timeout`, and `maxRetries`.
- Exposes:
  - `chat(messages, tools?)`: unified chat/tool-call entry point.
  - `detectLanguage(text)`: ISO-639-1 detection.
  - `voiceToText(buffer, mimeType)`: configurable `audioModel` (`whisper-1` by default).
  - `translateText(text, targetLanguage)`: returns `{ translatedText, confidence }`.
  - `describeImage(buffer, mimeType, prompt?)`: returns `{ description, language, confidence }`.

The `AiConfig` schema supports:
- `modelName` for chat/translation/image.
- `audioModel` for transcription.
- `imageModel` for vision-based image understanding.

### 2.2 `ChatService` (`src/services/ai/chatService.ts`)

`ChatResult` shape:

```ts
{
  content: string;          // AI reply in the customer's language
  contentZh: string;        // Chinese translation of the reply
  language: string;        // detected or chosen language
  originalText?: string;    // merged source text (transcription / description)
  originalTextZh?: string; // Chinese translation of originalText
  confidence?: number;     // media recognition confidence
  intent?: string;
  requiresHuman: boolean;
  requiresHumanReason?: string;
  toolCallCount?: number;
  audioUrl?: string;
  imageUrl?: string;
}
```

### MediaTranslationAgent

`src/services/ai/mediaTranslationAgent.ts` is a dedicated agent that only transcribes/describes and translates media/text to Chinese.

- Processes parts in order and tags them with `[1/total]`, `[2/total]`, etc.
- Does not call any customer-service tools.
- Uses a separate system prompt for image description:
  `You are a multilingual image description assistant...`
- Returns `{ originalText, originalTextZh, confidence, audioUrl, imageUrl }` for each part.

`processMessage` then merges the translated parts into one `originalText` / `originalTextZh` and sends it to the main chat model. If any media confidence is below the configured threshold, `requiresHuman` is set.

### 2.3 `ToolExecutor` (`src/services/ai/toolExecutor.ts`)

Customer-facing tools:
- `search_products`: multi-keyword, tag-filtered, batch-capable product search with weighted scoring and PostgreSQL full-text ranking.
- `check_order_status`
- `create_order`: supports `sale`, `appointment`, `delivery`.
- `add_customer_tag` / `update_customer_tag` / `delete_customer_tag` / `list_customer_tags`
- `list_product_tags`

`search_external_network` is kept in `ToolExecutor` but is **not** exposed in `ChatService.TOOLS`.

**No backend auto-tagging**: the agent decides when to call `add_customer_tag` with a tag like `sku:<SKU>`. The `CustomerTags` frontend component recognizes the `sku:` prefix and renders it as a gold "SKU: ..." tag.

### 2.4 `WhatsAppQueue` (`src/services/queue/messageQueue.ts`)

- Inbound messages are queued and consumed with configurable concurrency (`WHATSAPP_QUEUE_CONCURRENCY`, default 10).
- Messages from the same customer within `WHATSAPP_MESSAGE_MERGE_WINDOW_MS` (default 5000ms) are merged and processed once.
- Only transcribed/described text is stored in the conversation context; media files are kept as metadata only.

## 3. Model Selection

- Chat/translation/image: any multimodal model, e.g. `gpt-4o`.
- Voice transcription: `whisper-1` or any audio-capable model configured in `AiConfig.audioModel`.

If the endpoint supports end-to-end audio/image input on a single chat model (e.g. `gpt-4o-audio-preview`), the `processMessage` preprocessing can be replaced with direct `input_audio` / `image_url` content.

## 4. Caching

There is **no application-layer system prompt cache**. Provider-side **prefix caching** is relied on for repeated prompt prefixes.

## 5. Safety

- Product prices/inventory must come from `search_products` tool results, never from the model's training data.
- Customer IDs, phone numbers, emails, and internal tags must not be revealed.
- `safeChat` catches `ContentPolicyViolation` and returns a refusal requiring human handover.
- Low-confidence voice/image recognition automatically triggers human handover.

## 6. Database & Performance

- `database.ts` appends `connection_limit` and `statement_timeout` to `DATABASE_URL`.
- Product search combines ILIKE OR recall with `to_tsvector` + `ts_rank_cd` full-text ranking.
- Queue concurrency and message merge window are configurable via environment variables.

## 7. Load Test Results

- `/health`: 1000 requests / 200 concurrency, 381ms, RPS ~2624, 0 errors.
- Product search: 500 requests / 50 concurrency, 715ms, RPS ~699, 0 errors.
- Unit tests: 88/88 passing.
