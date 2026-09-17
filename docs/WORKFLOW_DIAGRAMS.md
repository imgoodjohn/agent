# 平台核心流程图（Mermaid）

## 1. 平台整体消息处理流程

```mermaid
flowchart TD
    subgraph "外部输入"
        W[WhatsApp Cloud API webhook]
        S[后台模拟 / POST /api/whatsapp/simulate]
        A[人工客服 / POST /api/messages]
    end

    W -->|签名验证| MQ[WhatsAppQueue.enqueueIncoming]
    S --> MQ
    A -->|sender=customer 也触发 message_received| MQ

    subgraph "队列层"
        MQ -->|合并 5s 窗口| Proc[processIncomingBatch]
        Proc -->|创建/查找 Customer| C[(Customer)]
        Proc -->|创建/更新 Conversation| Conv[(Conversation)]
    end

    subgraph "AI 处理"
        Proc --> CS[chatService.processMessage]
        CS -->|构建 system + assistant context + user| LLM[OpenAI/Ollama LLM]
        LLM -->|JSON response| Parser[parseResponse]
        Parser -->|tool_calls| TE[ToolExecutor]
        TE -->|search_products / get_customer_info / create_order / check_order_status| DB[(PostgreSQL)]
        TE -->|send_product_image| WS[WhatsAppSender]
        Parser -->|requiresHuman / waitForCustomer / finalReply| Res[ChatResult]
    end

    Res -->|sent success| Upd[更新 Conversation 消息/上下文/lastCustomerMessageAt]
    Res -->|sendFailed| H[requiresHuman=true 广播]
    Res -->|waitForCustomer| WT[scheduleWaitTimeout 延迟兜底]

    Upd --> WF[WorkflowService.trigger message_received]
    Upd --> BC[WebSocket broadcastConversationUpdate + broadcastNewMessage]

    subgraph "输出"
        WS -->|自由/模板消息| WOut[WhatsApp Cloud API]
        BC -->|实时推送| FE[前端 Inbox]
        WF -->|延时/标签/Webhook| Out[外部系统 / ScheduledMessage]
    end
```

## 2. AI 对话处理流程

```mermaid
flowchart TD
    In[用户输入 text/voice/image/document] --> PM[chatService.processMessage]
    PM --> MT[MediaTranslationAgent]
    MT -->|voice->transcription, image->description| Parts[input_parts]

    PM --> BL[buildSystemPrompt]
    BL -->|纯静态规则| SysMsg[system 消息]
    PM --> BCM[buildContextMessage]
    BCM -->|Customer name + orderId/orderStatus + language + knowledge + userPrompt| CtxMsg[assistant 内部上下文消息]
    PM --> BH[buildHistory]
    BH -->|过滤 tool 角色，保留 customer/ai/agent| Hist[历史消息]

    SysMsg -->|system only one| MS[Messages 数组]
    CtxMsg --> MS
    Parts -->|作为最新 user 消息| MS
    Hist --> MS

    MS --> AI[LLM chat.completions.create]
    AI -->|JSON with language/intent/replies/tool_calls| PR[parseResponse]

    PR --> TC{存在 tool_calls?}
    TC -->|是| TE[ToolExecutor.execute]
    TE -->|结果以 tool 角色回 LLM| AI
    TC -->|否 / 达到 maxIterations| Final[生成最终 ChatResult]

    PR --> CF{confidence < threshold?}
    CF -->|是| RH[requiresHuman=true]
    CF -->|否| Final

    PR --> WC{wait_for_customer?}
    WC -->|是| WF2[wait_for_customer 工具 + 延迟兜底]
    WC -->|否| Final

    Final --> Out[返回 content/contentZh/language + toolCalls]
    WF2 --> Out
    RH --> Out
```

## 3. AI 订单创建流程

```mermaid
flowchart TD
    In[客户表达购买/预约/派送意向] --> LLM[LLM 调用 create_order 工具]
    LLM --> Params{参数校验}
    Params -->|orderType=sale| V1[需要 productId + quantity]
    Params -->|orderType=appointment| V2[需要 appointmentTime]
    Params -->|orderType=delivery| V3[需要 shippingAddress]

    V1 --> Dup[查重：同 customer + 同 SKU + 今天 + pending/appointment_pending]
    V2 --> Dup
    V3 --> Dup

    Dup -->|存在重复| Append[追加摘要到现有订单，返回已有 orderId]
    Dup -->|无重复| Create[创建 Order]

    subgraph "订单数据"
        Create -->|status=pending / appointment_pending| O[(Order + OrderItem)]
        Create -->|外部系统配置时优先调用外部 API| Ext[externalOrderBaseUrl]
        Create -->|本地 DB 兜底| O
    end

    O --> Ctx[提取 orderContext orderId/orderStatus 写入 conversation.context]
    Ext -->|异步回调| CB[POST /api/orders/callback]
    CB -->|校验 secret + 归属| Update[更新本地订单状态]
    Update --> Ctx

    Ctx --> WF[触发 order_created / order_status_changed 工作流]
    WF --> Msg[发送订单确认 / 延时跟进消息]
```

## 说明

- `system` 消息保持静态，便于 LLM prefix cache。
- `assistant` 内部上下文消息加 `[Internal request context]` 标记，禁止模型向客户复述。
- `ToolExecutor` 所有订单相关工具返回经过 `sanitizeOrder` 的结果，不暴露电话、地址、备注等隐私。
