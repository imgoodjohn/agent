# 全站 QA 报告

> 目标：全站业务逻辑 + CRUD 测试，发现影响业务的问题并修复。

## 发现记录

### 1. 删除已有关联订单的商品会报 500 内部错误
- **位置**: `src/controllers/product.controller.ts` `deleteProduct`
- **现象**: 当商品已被订单引用时，`prisma.product.delete` 因外键约束 `OrderItem.product @relation(onDelete: Restrict)` 抛异常，返回 500。
- **期望**: 删除前应校验是否存在订单项，返回 400 并提示“该商品已被订单使用，无法删除”，或设计为更友好的错误。
- **状态**: 已修复

### 2. 商品管理前端表单缺少 SKU 字段
- **位置**: `frontend/src/pages/ProductsPage.tsx`
- **现象**: 后端 `Product` 模型和 API 支持 `sku`，但前端新增/编辑表单和表格均未展示 SKU，导致无法通过 UI 维护 SKU，影响 `search_products` / `create_order` 按 SKU 匹配。
- **修复**: `Product` 接口、表格、`handleEdit`、表单均加入 `sku` 字段。
- **状态**: 已修复

### 3. 工作流页面因 `/api/users` 对非管理员返回 403 导致加载失败
- **位置**: `frontend/src/components/WorkflowSettings.tsx`、`WorkflowCanvas.tsx` 与 `src/routes/user.routes.ts`
- **现象**: 非管理员（agent）打开工作流设置时，前端请求 `/api/users` 报 403，导致页面提示「加载失败」，无法为 `assign_to_user` 等动作选择目标客服。
- **修复**: 后端新增 `GET /api/users/agents` 返回活跃用户（不暴露敏感字段），前端工作流相关组件改调该接口。
- **状态**: 已修复

### 4. `sendProductImage` 工具传 `new Date()` 作为 WhatsApp 24h 窗口参考时间
- **位置**: `src/services/ai/toolExecutor.ts` `sendProductImage`
- **现象**: AI 发送产品图片时传入 `new Date()` 作为 `windowReferenceTime`，导致 `canSendFreeForm` 用当前时间判断，24h 窗口外的客户也可能被强行发图。
- **修复**: 改为读取该客户最近会话的 `lastCustomerMessageAt` 传入。
- **状态**: 已修复

### 5. `ai.controller` 通知预览可能因 `result.content` 为空而抛异常
- **位置**: `src/controllers/ai.controller.ts` `chat` / `voiceMessage` / `whatsappVoiceMessage`
- **现象**: 当 AI 返回 `requiresHuman` 且 `content` 为空时，`lastMessage: result.content.substring(0, 100)` 会抛出 `TypeError: Cannot read properties of undefined`，导致接口 500。
- **修复**: 统一改为 `result.content?.substring(0, 100) || ''`。
- **状态**: 已修复

### 6. 订单创建库存扣减与订单写入非原子
- **位置**: `src/controllers/order.controller.ts` `createOrder`
- **现象**: 先 `await prisma.product.update` 扣库存，再 `prisma.order.create`；如果订单创建失败，库存已被扣减且不会回滚。
- **修复**: 将库存扣减与订单创建包在同一个 `prisma.$transaction` 中。
- **状态**: 已修复

### 7. 创建客户未校验手机号唯一性
- **位置**: `src/routes/customer.routes.ts` `POST /customers`
- **现象**: 直接用 `prisma.customer.create` 插入手机号，若手机号已存在会触发 Prisma 唯一约束异常，返回 500。
- **修复**: 创建前 `findUnique` 校验，存在时返回 409。
- **状态**: 已修复

### 8. 订单状态更新未校验合法值
- **位置**: `src/controllers/order.controller.ts` `updateOrderStatus`
- **现象**: 直接写入前端传入的 `status`，可能写入未定义的业务状态字符串，导致后续流程判断异常。
- **修复**: 增加 `pending/paid/shipped/delivered/cancelled` 白名单校验。
- **状态**: 已修复

### 9. `lastCustomerMessageAt` 使用消息处理开始时间而非最后一条客户消息时间
- **位置**: `src/services/queue/messageQueue.ts` `processIncomingBatch`
- **现象**: `lastCustomerMessageAt` 初始化为 `new Date()`（处理开始时间），随后用于 WhatsApp 24h 窗口判断和 `sendText`。如果队列处理有延迟，会导致窗口判断偏差。
- **修复**: 在构建完 `customerMessages` 后，使用最后一条客户消息的 `timestamp` 更新 `lastCustomerMessageAt`。
- **状态**: 已修复

### 10. 标签 `createTag` 与 `ensureTags` id 归一化不一致
- **位置**: `src/services/tag.service.ts` `createTag`
- **现象**: `createTag` 直接保存原始 id，而 `ensureTags` / `resolveTagId` 会把中文转成拼音 slug。AI 用中文 id 创建标签后，再按名称添加/查找时会重复创建不同 id 的同名标签。
- **修复**: `createTag` 也调用 `toId` 对 id 做 ASCII slug 归一化，同时保留原始 id 作为 `name` 默认值。
- **状态**: 已修复

### 11. `get_customer_memory` 返回结果缺少 `id`
- **位置**: `src/services/ai/toolExecutor.ts` `getCustomerMemory`
- **现象**: 返回的记忆列表没有 `id` 字段，AI 后续要调用 `update_customer_memory` 时拿不到 `memoryId`。
- **修复**: 在返回数据中加入 `id`。
- **状态**: 已修复

### 12. 工作流/跟进规则的 `add_tag` 没有走标签归一化
- **位置**: `src/services/workflow.service.ts` / `src/services/followUp.service.ts`
- **现象**: `add_tag` / `remove_tag` 直接拿 payload 字符串写进 `customer.tags`，可能产生中文 id 或重复名称，与 `tagService` 不一致。
- **修复**: `add_tag` 调用 `tagService.ensureTags` 取归一化 id，`remove_tag` 调用 `tagService.resolveTagId` 解析 id；`followUpService` 的 `add_tag` 也走 `ensureTags`。
- **状态**: 已修复

### 13. 工作流 `request_takeover` / `assign_to_user` 覆盖会话 `context.language`
- **位置**: `src/services/workflow.service.ts`
- **现象**: 两个动作在更新 `context` 时把 `language` 重置为空字符串，导致后续 WhatsApp 模板语言判断回退到 `zh_CN`，可能给非中文客户发中文模板。
- **修复**: 更新 `context` 时合并原有 `context`，保留 `language` 等字段。
- **状态**: 已修复

### 14. 批量更新会话接口 `value` 未校验
- **位置**: `src/controllers/inbox.controller.ts` `batchUpdateConversations`
- **现象**: `action=status` 时 `value` 是 `z.any()`，可能写入任意非法状态；`assignedTo` / `priority` 也未做类型校验。
- **修复**: 根据 action 对 `value` 分别校验状态枚举、UUID / null、0-5 整数。
- **状态**: 已修复

### 15. 商品 SKU 唯一性未做前置校验
- **位置**: `src/controllers/product.controller.ts` `createProduct` / `updateProduct`
- **现象**: `sku` 字段在 Prisma 中加了 `@unique`，但创建/更新时没有先查重，直接写入会因唯一约束抛 500。
- **修复**: 创建/更新前分别按 `sku` / `sku + id ≠ 当前` 查询，重复时返回 409 并复用已有的 `product_sku_exists` 文案。
- **状态**: 已修复

### 16. 创建订单时 `orderStatus` 未校验
- **位置**: `src/controllers/order.controller.ts` `createOrderSchema`
- **现象**: `createOrder` 接口接受任意 `orderStatus`，直接写入 `status`，与 `PATCH /orders/:id/status` 的白名单逻辑不一致，可能产生非法订单状态。
- **修复**: `createOrderSchema` 中 `orderStatus` 改为枚举 `pending/paid/shipped/delivered/cancelled`，与更新接口共用同一个状态白名单。
- **状态**: 已修复

### 17. 更新用户邮箱未做唯一性校验
- **位置**: `src/controllers/user.controller.ts` `updateUser`
- **现象**: 管理员更新用户邮箱时，没有检查是否与其他用户重复，可能触发 Prisma 唯一约束 500。
- **修复**: 在更新前用 `findFirst` 查重，重复返回 409 `Email already exists`。
- **状态**: 已修复

### 18. 手动分配会话后状态/上下文未同步
- **位置**: `src/controllers/inbox.controller.ts` `assignConversation` / `batchUpdateConversations`
- **现象**: 手动把会话分配给客服时只改 `assignedTo`，没把 `status` 改成 `unread`，也没改 `context.aiHandling/requiresHuman`，导致列表里可能看不到或仍显示 AI 接管。
- **修复**: 分配时把 `status` 置为 `unread`，合并 `context` 设置 `aiHandling=false, requiresHuman=false, assignedBy='manual'`，并广播 `conversation:updated`；批量分配也同步把 `status` 置为 `unread`。
- **状态**: 已修复

### 19. AI 处理消息时覆盖 conversation.context 导致已有上下文丢失
- **位置**: `src/controllers/ai.controller.ts` `chat` / `voiceMessage` / `whatsappVoiceMessage`
- **现象**: 保存 AI 回复时直接用新的 `context` 对象写入，会覆盖工作流之前写入的 `orderId`、标签、语言等上下文，影响后续业务判断和模板语言。
- **修复**: 三个入口都先读取原有 `context` 再 `...prevContext` 合并，保留既有业务上下文。
- **状态**: 已修复

### 20. WhatsApp 队列处理同样覆盖 conversation.context 且未清理等待标记
- **位置**: `src/services/queue/messageQueue.ts` `processIncomingBatch` / `sendWaitFinalReply`
- **现象**: 入站消息队列保存会话时也是直接写新 `context`，丢失原有上下文；非等待分支和超时兜底回复后没有清理 `waitForCustomerUntil`，可能让后续流程误判仍在等待。
- **修复**: 两处都先 `...prevContext` 合并，非等待场景把 `waitForCustomerUntil` 置为 `undefined` 清理。
- **状态**: 已修复

### 21. AI 对话未真正检测语言，`context.language` 会一直是 `auto`
- **位置**: `src/services/ai/chatService.ts` `chat` / `processMessage`
- **现象**: `processMessage` 默认把 `language` 设为 `'auto'` 后传给 `chat`；`chat` 在 `buildSystemPrompt`、`wrapUserMessage` 和返回结果里都没有把 `auto` 解析成实际 ISO 语言码。结果 `conversation.context.language` 长期为 `auto`，`WhatsAppSenderService.resolveTemplateLanguage` 找不到映射就 fallback 到 `zh_CN`，可能给非中文客户发中文模板。
- **修复**: 在 `chat` 方法内，当 `language === 'auto'` 时，用当前用户输入文本调用 `chatService.detectLanguage` 得到真实 ISO 码；再用 `resolvedLanguage` 构建 prompt、包装用户消息并返回，确保上下文里存的是真实语言。
- **状态**: 已修复

### 22. 等待超时兜底回复未优先使用会话已识别语言
- **位置**: `src/services/queue/messageQueue.ts` `sendWaitFinalReply`
- **现象**: 超时后调用 `this.chat.forceFinalReply(customerId, history, 'auto')`，没有利用会话 `context` 中已经识别好的语言，又触发一次不必要的检测，且在无输入样本时只能回退到 `en`。
- **修复**: 从 `conversation.context` 读取已有的 `language` 传入 `forceFinalReply`；没有时才用 `'auto'` 让 `chat` 自行兜底检测。
- **状态**: 已修复

### 23. 更新客户手机号未校验唯一性
- **位置**: `src/routes/customer.routes.ts` `PUT /customers/:id`
- **现象**: 更新客户资料时如果修改手机号，没有检查是否与其他客户重复，可能触发 Prisma 唯一约束 500。
- **修复**: 更新前按 `phoneNumber` + `id ≠ 当前` 查询，重复时返回 409。
- **状态**: 已修复

### 24. 批量分配会话时上下文未同步且会覆盖原有上下文
- **位置**: `src/controllers/inbox.controller.ts` `batchUpdateConversations`
- **现象**: `action=assignedTo` 原先用 `updateMany` 只更新 `assignedTo` 和 `status`，没有改 `context.aiHandling/requiresHuman`；且直接写 `{ aiHandling: false, requiresHuman: false, assignedBy: 'batch' }` 会丢失 `language`、`orderId` 等已有上下文。
- **修复**: 批量分配改为先查出当前会话的 `context`，逐条 `prisma.$transaction` 更新，合并原有 `context` 并设置 `aiHandling=false`、`requiresHuman=false`、`assignedBy='batch'`。
- **状态**: 已修复

### 25. WhatsApp 模拟接口覆盖会话上下文并丢失 `waitForCustomerUntil` / 最后客户消息时间
- **位置**: `src/routes/whatsapp.routes.ts` `/api/whatsapp/simulate`
- **现象**: 模拟 WhatsApp 消息时直接用新的 `context` 对象覆盖原有上下文，会丢失 `language`、`orderId`、`waitForCustomerUntil` 等；且 `lastCustomerMessageAt` 用 `new Date()` 而不是本次客户消息的真实时间，影响 24h 窗口判断。
- **修复**: 在 `processMessage` 后重新读取会话获取工具（如 `wait_for_customer`）对 `context` 的更新；合并 `prevContext`；`lastCustomerMessageAt` 改为取最后一条客户消息时间戳；`waitForCustomerUntil` 仅在 `result.waitForCustomer` 时保留。

### 26. 多个列表/搜索接口未使用大小写不敏感匹配，导致搜索不到目标记录
- **位置**: `src/routes/customer.routes.ts`、`src/controllers/order.controller.ts`、`src/controllers/product.controller.ts`、`src/routes/knowledge.routes.ts`
- **现象**: PostgreSQL 默认 `LIKE` 大小写敏感，前端/AI 搜索小写关键词时，无法匹配大写记录；产品列表还缺少 `sku` 搜索。
- **修复**: 在这些接口的 `contains` 查询中加入 `mode: 'insensitive'`；产品列表额外按 `sku` 搜索。
- **状态**: 已修复

### 27. `/api/conversations` 列表按创建时间排序，活跃会话会被沉底
- **位置**: `src/controllers/conversation.controller.ts` `listConversations`
- **现象**: 该接口（聊天/会话管理页使用）按 `createdAt desc` 排序，客户重新发消息后不会排到最前，影响客服查看最新会话。
- **修复**: 改为按 `lastMessageAt: 'desc'` 排序，与收件箱列表一致。
- **状态**: 已修复

### 28. 认证中间件未校验账号是否被禁用
- **位置**: `src/middleware/auth.ts` `authenticate`
- **现象**: 只要 JWT 没过期，即使管理员把 `user.isActive` 设为 `false`，该 token 仍可调用所有受保护接口，禁用的账号不能真正失效。
- **修复**: `authenticate` 改为 async，验证 token 后查库确认用户存在且 `isActive=true`，并实时用数据库中的 `role` 覆盖 token 中的角色。
- **状态**: 已修复

### 29. 人工发消息时未保护 `messages` 空值，可能崩溃
- **位置**: `src/controllers/message.controller.ts` `sendMessage`
- **现象**: `conversation.messages` 为 `null` 时，`messages.push` 会抛出 `Cannot read properties of null`，导致客服无法发消息；`detectCustomerLanguage` 中 `m.content.startsWith` 也未做空值保护。
- **修复**: 发消息前使用 `(conversation.messages as any[]) || []`；采样语言时用 `m.content?.startsWith`。
- **状态**: 已修复

### 30. AI 创建/查询订单后没有把订单上下文同步到会话
- **位置**: `src/services/queue/messageQueue.ts` `processIncomingBatch`、`src/routes/whatsapp.routes.ts` `/api/whatsapp/simulate`
- **现象**: `create_order` / `check_order_status` 工具执行后，返回的订单 `id` / `status` 没有写进 `conversation.context`，导致后续多轮对话无法知道当前处理的是哪笔订单，也无法准确回答“我的订单到哪了”。
- **修复**: 新增 `extractOrderContext` 工具结果解析，处理完消息后把 `orderId` 和 `orderStatus` 合并进会话 `context`；模拟接口也做同样处理。
- **状态**: 已修复

### 31. AI 系统提示词未注入当前订单上下文
- **位置**: `src/services/ai/chatService.ts` `buildSystemPrompt`
- **现象**: 即使 `conversation.context` 里有 `orderId`，`buildSystemPrompt` 也没有把它告诉模型，模型只能靠工具再次查询，增加延迟且容易出错。
- **修复**: 在 `buildSystemPrompt` 中根据 `customerId` 读取最新会话的 `context`，把 `orderId` 和 `orderStatus` 作为 `- Active order` 注入 Customer context。
- **状态**: 已修复

### 32. `chat` 方法仍预先调用 `detectLanguage`，与“业务模型识别语言”设计冲突
- **位置**: `src/services/ai/chatService.ts` `chat`
- **现象**: 之前为了“避免 context.language 一直是 auto”，在 `chat` 里用单独的 `detectLanguage` 调用来预检测语言；与你要求的“让业务模型自己识别语言”冲突，且消耗一次额外 LLM 调用。
- **修复**: 去掉预检测，把 `language` 识别字段加入模型输出 JSON schema；`chat` 返回时优先使用模型输出的 `language` 字段，回退到传入参数 / `prevContext.language`。
- **状态**: 已修复

### 33. 前端聊天窗口缺少新消息自动滚动/高亮/滚动锁定与 cookie 记忆
- **位置**: `frontend/src/components/ChatPanel.tsx`
- **现象**: 当前会话收到新消息时没有滚动到新消息、没有高亮提示；用户手动滚动查看历史时会被自动滚动干扰；也没有记忆“是否锁定滚动”的状态。
- **修复**:
  - 新增消息到达时自动 `scrollIntoView` 到底部，并给气泡加 `chatFlash` 动画高亮 2.5s。
  - 顶部操作区新增「锁定滚动」按钮；锁定后收到新消息不再自动滚动，而是在底部显示“新消息”悬浮按钮，点击再滚动到底部。
  - 滚动锁定状态通过浏览器 cookie `chatScrollLocked` 持久化。
- **状态**: 已修复

### 34. `buildSystemPrompt` 把大量动态上下文塞进 system 消息，影响 Prompt Cache 命中
- **位置**: `src/services/ai/chatService.ts` `buildSystemPrompt` / `buildContextMessage`
- **现象**: OpenAI / 兼容端的 prompt prefix 缓存要求请求开头有一段 ≥1024 tokens 的静态内容。当前 `system` 消息里混入了 `customerName`、`language`、`recentCategories`、`activeOrderContext`、`knowledgeContext`、`userPrompt` 等动态内容，每次请求前缀都不同，难以命中缓存。
- **修复**: `buildSystemPrompt` 现在只返回静态 Rules；新增 `buildContextMessage` 把动态上下文拼装成一条 `assistant` 消息，紧跟在唯一的 `system` 消息之后。`user` 角色只保留真实客户输入，避免角色串起来。这样同一段 system 提示在多轮/多客户间复用，prefix cache 命中条件得到满足。
- **状态**: 已修复

### 35. 多处会话/消息/订单 API 返回的客户信息缺少 `name`
- **位置**: `src/controllers/conversation.controller.ts`、`message.controller.ts`、`inbox.controller.ts`、`order.controller.ts`、`src/services/followUp.service.ts`
- **现象**: 这些接口在 `customer` 的 `select` 里只选了 `id` / `phoneNumber` / `tags`，没有 `name`。前端 `InboxPage`、`ChatPanel` 等位置使用 `customer.name` 显示时会永远 fallback 到手机号，且通知/弹窗无法展示客户姓名。
- **修复**: 统一把相关 `customer.select` 加上 `name: true`。
- **状态**: 已修复

### 36. 人工发送消息未按真实 `lastCustomerMessageAt` 判断 WhatsApp 24h 窗口
- **位置**: `src/controllers/message.controller.ts` `sendMessage`
- **现象**: 客服手动发消息时调用 `senderService.sendText(phone, content)`，没传 `windowReferenceTime`，`WhatsAppSenderService.canSendFreeForm` 会默认用当前时间，导致超过 24h 窗口仍误发自由消息，WhatsApp 会返回错误/扣费失败。
- **修复**: 手动发送时把 `conversation.lastCustomerMessageAt` 作为第三个参数传入 `sendText`。
- **状态**: 已修复

### 37. `messageVariableService` 的 `{{variable}}` 正则表达式双转义，导致工作流消息变量无法解析
- **位置**: `src/services/messageVariable.service.ts` `extractVariables` / `resolveVariables`
- **现象**: 工作流消息里的 `{{customerName}}`、`{{orderNumber}}`、`{{context.xxx}}` 等占位符没有被替换，实际发送的消息会原样包含 `{{...}}`，影响用户体验。
- **修复**: 修正 `extractVariables` 和 `resolveVariables` 中的正则，使 `{{` 和 `}}` 正确匹配，变量现在能正常替换。
- **状态**: 已修复

### 38. 公开注册接口允许传入 `role: admin`，非首个用户可注册为管理员
- **位置**: `src/controllers/auth.controller.ts` `register`
- **现象**: `/api/auth/register` 的 schema 接受 `role` 字段，且 `assignedRole = existingUserCount === 0 ? 'admin' : role || 'agent'`。首个用户之后，任何人注册时传 `role: 'admin'` 就能直接成为管理员。
- **修复**: 从注册 schema 移除 `role` 字段，首个用户自动为 admin，其余公开注册统一为 `agent`。
- **状态**: 已修复

### 39. 集成配置接口明文返回 `whatsappAccessToken` / `metaAppSecret`，且 PUT 会用脱敏值覆盖真实 token
- **位置**: `src/routes/settings.routes.ts`
- **现象**: 
  - `GET /api/settings/config` 把 `whatsappAccessToken` 和 `metaAppSecret` 原样返回给前端，存在泄露风险。
  - `PUT /api/settings/integration-config` 只要收到 token 就写入，如果前端把脱敏值（如 `sk-xxx...yyy`）传回，会覆盖掉真实 token。
- **修复**: GET 时使用 `maskApiKey` 脱敏；PUT 时通过 `isMaskedKey` 判断，只有提供真实未脱敏 token 才覆盖。
- **状态**: 已修复

### 40. 定时任务配置接口未校验 cron 表达式，导致无效 schedule 被保存且任务被静默跳过
- **位置**: `src/routes/cron.routes.ts` `PUT /api/cron/configs/:id`
- **现象**: 更新 cron 配置时如果传入无效 schedule，`CronConfigService.update` 直接写库；随后 `cronService.reload()` 调用 `validate()` 发现表达式非法，只 skip 该任务，没有任何错误提示，管理员以为任务正常运行。
- **修复**: 在路由层用 `node-cron` 的 `validate()` 校验 schedule，非法时直接返回 400。
- **状态**: 已修复

### 41. Meta 广告账户 API 把 `accessToken` 明文返回给前端，且更新可能被脱敏值覆盖
- **位置**: `src/controllers/meta.controller.ts`
- **现象**: `createAccount` / `listAccounts` / `updateAccount` 直接使用 Prisma 返回的完整对象，把 `accessToken` 原样暴露；`updateAccount` 也可能把前端传回的 `EAAxxx...xxx` 这类脱敏值写进数据库，导致真实 token 丢失。
- **修复**: 响应前用 `sanitizeAccount` 删除 `accessToken`；`updateAccount` 中如果收到脱敏占位值，则跳过 `accessToken` 字段。
- **状态**: 已修复

### 42. WhatsApp 媒体服务缓存 `accessToken` 不刷新
- **位置**: `src/services/whatsapp/mediaService.ts`
- **现象**: `WhatsAppMediaService.getAccessToken` 把 token 缓存在实例变量里，后台更新 WhatsApp access token 后，音频/图片下载仍使用旧 token，导致媒体处理失败，直到服务重启。
- **修复**: 移除实例缓存，每次从 `integrationConfig` 读取最新 token。
- **状态**: 已修复

### 43. 客户 API 更新/删除/记忆操作缺少存在性/归属校验
- **位置**: `src/routes/customer.routes.ts`
- **现象**: `PUT /customers/:id` 未校验客户是否存在，且未提供 `tags` 时会用空数组覆盖现有标签；`PATCH /:id/notes`、记忆 `PUT/DELETE` 也未校验归属，可通过任意 `memoryId` 修改其他客户记忆；`DELETE /customers/:id` 未阻止仍有订单/会话的客户，导致外键约束 500。
- **修复**: 更新/备注/删除前 `findUnique` 校验；`PUT` 仅在 `tags` 显式传入时覆盖；记忆操作校验 `customerId` 匹配；删除前检查 `orders`/`conversations`，非空返回 409。
- **状态**: 已修复

### 44. 订单/用户/会话 CRUD 接口缺少存在性校验
- **位置**: `src/controllers/order.controller.ts`、`user.controller.ts`、`inbox.controller.ts`
- **现象**: `PATCH /orders/:id/status` 直接 `update` 不存在的订单会抛 P2025 错误；`PUT /users/:id` 和 `DELETE /users/:id` 缺少存在性/自我保护；`inbox` 的状态、分配、优先级、切回 AI 以及批量分配均未校验目标会话/用户是否存在，可能产生 500 或误报成功。
- **修复**: 在更新/删除前加 `findUnique` 存在性检查；用户删除禁止自删和删除最后一个 active admin；inbox 批量分配也校验目标用户存在。
- **状态**: 已修复

### 45. 工作流规则更新/删除接口缺少存在性校验
- **位置**: `src/controllers/workflow.controller.ts`
- **现象**: `PUT /workflows/rules/:id` 和 `DELETE /workflows/rules/:id` 直接调用 Prisma update/delete，不存在的 id 会触发 P2025，返回 500 而非 404。
- **修复**: 在修改/删除前 `findUnique` 校验工作流规则是否存在。
- **状态**: 已修复

### 46. 全局错误处理未捕获 Prisma P2025
- **位置**: `src/middleware/errorHandler.ts`
- **现象**: 多处 CRUD 在更新/删除不存在的记录时会抛出 Prisma `P2025` 错误，当前全局 error handler 统一返回 500，没有给出正确的 404。
- **修复**: 在全局错误处理中识别 `PrismaClientKnownRequestError` 且 `code === 'P2025'`，统一返回 404 `Resource not found`。
- **状态**: 已修复

### 47. `conversation.messages` 被 Prisma JSON `{push}/{set}` 运算符污染
- **位置**: `src/controllers/ai.controller.ts`、`src/services/queue/messageQueue.ts`
- **现象**: `messages` 是 `Json` 标量字段，不是 scalar list，但代码用了 `messages: { push: [...] }` 和 `messages: { set: [...] }`，结果数据库里存的实际 JSON 是 `{"push": [...]}` / `{"set": [...]}`，聊天历史会被破坏成对象而不是数组。
- **修复**: 将现有消息数组取出、追加新消息后，直接把普通数组赋给 `messages`；移除 `{push}`/`{set}` 包装。
- **状态**: 已修复

### 49. AI 等待客户继续时丢失 `orderContext`
- **位置**: `src/services/queue/messageQueue.ts` `processIncomingBatch`
- **现象**: 当 `result.waitForCustomer` 为 true 时，代码把 `context` 直接覆盖成等待状态，但没有合并 `orderContext`；如果本轮对话里 AI 刚创建了订单，后续等待超时后的最终回复就无法识别当前订单。
- **修复**: 在 `waitForCustomer` 分支的 `context` 里加入 `...orderContext`。
- **状态**: 已修复

### 48. 集成配置 `whatsappVerifyToken` 泄露且可能被脱敏值覆盖
- **位置**: `src/routes/settings.routes.ts`
- **现象**: `GET /api/settings/config` 原样返回 `whatsappVerifyToken`；`PUT /api/settings/integration-config` 没有判断该 token 是否被脱敏，会把 `abc...xyz` 这样的占位字符串写进数据库，导致 WhatsApp webhook 验证失败。
- **修复**: GET 时对 `whatsappVerifyToken` 也做脱敏；PUT 时只有非脱敏值才覆盖，创建新配置时要求必须提供真实 token。
- **状态**: 已修复

### 50. AI 业务模型未把 `toolCalls` 返回给调用方，导致订单上下文提取失效
- **位置**: `src/services/ai/chatService.ts` `chat`
- **现象**: `chat` 执行工具调用后只在 `wait_for_customer` 分支返回 `toolCalls`，正常生成回复的最终 return 没有带上 `toolCalls`。`messageQueue` / `whatsapp.routes.ts` / `ai.controller` 都靠 `result.toolCalls` 提取 `orderContext`，结果永远拿不到 `orderId`，创建的订单无法在后续轮次被识别。
- **修复**: 在 `chat` 的两个 `return`（`wait_for_customer` 兜底与最终回复）中均加入 `toolCalls`，并保证 `ChatResult` 接口已声明该字段。
- **状态**: 已修复

### 51. 等待超时兜底回复后未合并 `orderContext`
- **位置**: `src/services/queue/messageQueue.ts` `sendWaitFinalReply`
- **现象**: `sendWaitFinalReply` 生成最终回复后写入 context 时，没有从 `result.toolCalls` 提取订单信息；如果最终回复里触发了 `create_order` / `check_order_status`，订单上下文会丢失。
- **修复**: 在保存 context 前调用 `this.extractOrderContext(result.toolCalls)` 并展开合并。
- **状态**: 已修复

### 52. `ai.controller` 文本/语音入口未把订单上下文写回会话
- **位置**: `src/controllers/ai.controller.ts` `chat` / `voiceMessage` / `whatsappVoiceMessage`
- **现象**: 这三个直接调用 `chatService` 的入口在更新 `conversation.context` 时只写了 `aiHandling` / `requiresHuman` / `language`，没有提取工具调用里的订单信息，导致通过 API 直接处理的消息创建的订单无法在后续对话中复用。
- **修复**: 增加 `extractOrderContext` 工具函数，在上述三个入口把 `orderId` / `orderStatus` 合并进 `context`。
- **状态**: 已修复

### 53. `runScheduledMessages` 只处理一轮，工作流 `wait -> send_message` 链会延迟到下次 cron
- **位置**: `src/services/workflow.service.ts` `runScheduledMessages`
- **现象**: 工作流 `wait` 动作恢复执行后，如果后续 `send_message` 创建了新的 `scheduledMessage`，原方法只跑完当前 pending 列表就结束了，新消息要等到下一次 cron 才能发出，导致 follow-up 消息延迟。
- **修复**: 把 `runScheduledMessages` 改为循环，持续处理新创建的定时消息，最多 10 轮，避免链式工作流断档。
- **状态**: 已修复

### 54. 客户列表排序按最近互动；客户详情会话排序已移除
- **位置**: `src/routes/customer.routes.ts`
- **现象**: 客户列表按 `createdAt` 排序，最近有互动的老客户会沉底；客户详情里的 `conversations` 原先按 `createdAt` 排序。
- **修复**: 客户列表/按标签搜索改为 `updatedAt: 'desc'`。由于业务上一个客户只对应一个会话、共用上下文，客户详情里的会话排序已移除，不再按 `lastMessageAt` 排序。
- **状态**: 已修复

### 55. AI 看不到人工客服发送的消息，API 入口也未把历史消息转成模型格式
- **位置**: `src/services/queue/messageQueue.ts` `buildHistory` / `src/controllers/ai.controller.ts`
- **现象**: `messageQueue` 构建对话历史时只保留了 `customer` 和 `ai` 的消息，把 `agent` 消息过滤掉了，导致 AI 接管后不知道客服之前说过什么；`ai.controller` 三个入口直接把数据库消息数组传给 `processMessage`，但 `chatService` 按 `role` 字段过滤，结果 API 入口的历史消息全部被丢弃。
- **修复**: `buildHistory` 增加 `agent` 作为 `assistant`；`ai.controller` 新增 `buildChatHistory` 把数据库 `from` 字段映射成 `role` 后再传入。
- **状态**: 已修复

### 56. 人工客服消息的翻译版本没有进入 AI 历史，可能误导语言识别
- **位置**: `src/services/queue/messageQueue.ts` `buildHistory` / `src/controllers/ai.controller.ts` `buildChatHistory`
- **现象**: 构建历史时直接用 `content`（客服输入的源语言），如果客服用中文回复英文客户，AI 看到的历史是中文，可能把后续回复也生成中文。
- **修复**: 取 `customerContent || content || contentZh`，优先使用实际发给客户的翻译文本作为 AI 看到的 assistant 内容。
- **状态**: 已修复

### 57. 人工接管/待人工的会话，新客户消息仍触发 AI 自动回复
- **位置**: `src/services/queue/messageQueue.ts` `processIncomingBatch`
- **现象**: 当会话已分配给某个客服，或 `context.aiHandling === false` 等待人工时，新客户消息进来仍会走 `chat.processMessage`，导致 AI 在人工处理过程中自动回复甚至执行工具。
- **修复**: 在调用 AI 之前判断 `assignedTo` 或 `aiHandling === false`；如果处于人工处理状态，只追加客户消息、标记 `unread` 并广播，已分配时不弹 `needsHuman`，待人工时继续广播 `conversation:needsHuman`。
- **状态**: 已修复

### 58. `/api/messages` 以 `customer` 身份发消息未更新 `lastCustomerMessageAt`
- **位置**: `src/controllers/message.controller.ts` `sendMessage`
- **现象**: 通过 `POST /api/messages` 模拟客户消息时只更新了 `lastMessageAt`，没有更新 `lastCustomerMessageAt`，后续 24h 窗口判断会误判。
- **修复**: `sender === 'customer'` 时同步写入 `lastCustomerMessageAt: new Date()`。
- **状态**: 已修复

### 59. 工作流 `set_priority` 未校验范围，可写入非法优先级
- **位置**: `src/services/workflow.service.ts` `set_priority`
- **现象**: `priority` 字段只做了 `Number.isNaN` 校验，可写入负数或超大值，影响列表排序和显示。
- **修复**: 增加 `priority >= 0 && priority <= 5` 校验，非法时返回错误。
- **状态**: 已修复

### 60. `/api/users/agents` 应把管理员等同于客服返回
- **位置**: `src/controllers/user.controller.ts` `listAgents`
- **现象**: 工作流「分配给客服」下拉列表等需要选择处理人的场景，管理员也具备客服能力，但接口可能漏掉管理员或只返回普通客服。
- **修复**: `role` 过滤改为 `{ in: ['agent', 'admin'] }`，管理员等同于客服返回。
- **状态**: 已修复

### 61. 工作流/跟进发送的定时消息未写入会话历史
- **位置**: `src/services/workflow.service.ts` `runScheduledMessages`
- **现象**: `send_message` / `followUp` 通过 scheduled message 发送后只标记 `sent: true`，没有把消息追加到 `conversation.messages`，客服和 AI 后续都看不到这条消息。
- **修复**: 发送成功后调用 `appendScheduledMessageToConversation`，把消息以 `from: 'ai'` 形式写入会话并广播更新。
- **状态**: 已修复

### 62. 客户标签移除未做归一化，中文标签名无法删除
- **位置**: `src/routes/customer.routes.ts` `PATCH /:id/tags`
- **现象**: `add` 会调用 `tagService.ensureTags` 把中文转成拼音 id 入库，但 `remove` 直接用原始字符串从 `Set` 删除，导致中文名标签删不掉。
- **修复**: `remove` 时先用 `tagService.resolveTagId(tag)` 解析成 id 再删除。
- **状态**: 已修复

### 63. 含 Token 的设置接口仅认证未授权
- **位置**: `src/routes/settings.routes.ts` `PUT /ai-config`、`PUT /integration-config`、`PUT /system-config`
- **现象**: 更新 AI API Key、WhatsApp 接入 Token、Meta Secret、系统环境变量等敏感配置只要求登录，普通客服也能修改。
- **修复**: 三个 `PUT` 端点均增加 `authorize('admin')`，仅管理员可修改 Token/敏感配置；`GET /config` 仍保持脱敏返回给已登录用户查看。
- **状态**: 已修复

### 64. 会话详情/已读等接口未返回 24h 窗口状态
- **位置**: `src/controllers/inbox.controller.ts` `markConversationRead`、`src/controllers/conversation.controller.ts` `getConversationById` 等
- **现象**: 只有列表接口计算 `is24HourWindowOpen` / `canSendFreeMessage`，详情/已读返回的会话对象缺少该字段，前端在切会话或 WebSocket 更新后可能丢失 24h 窗口状态。
- **修复**: 前端 `ChatPanel` 改为根据 `conversation.messages` 中最新客户消息时间本地计算 24h 窗口，不再依赖后端单点字段；发送按钮/输入框在窗口关闭时自动禁用。
- **状态**: 已修复

### 65. 客户详情里的会话排序已移除
- **位置**: `src/routes/customer.routes.ts` `GET /:id` / `GET /:id/system-data`
- **现象**: 之前将客户详情页关联会话改为 `lastMessageAt: 'desc'` 排序，但业务上一个客户只对应一个会话，排序无意义。
- **修复**: 移除客户详情里 `conversations` 的 `orderBy` 排序。
- **状态**: 已修复

### 66. 顶部通知点击跳转参数与收件箱不匹配
- **位置**: `frontend/src/layouts/DashboardLayout.tsx`
- **现象**: `conversation:needsHuman` / `message:new` 通知的链接使用 `?c=${conversationId}`，而 `InboxPage` 读取的是 `?conversationId=${conversationId}`，点击通知无法自动打开对应会话。
- **修复**: 统一将通知链接参数改为 `conversationId`。
- **状态**: 已修复

### 67. 撤销：AI 更新客户邮箱唯一性校验
- **位置**: `src/services/ai/toolExecutor.ts` `updateCustomerInfo`
- **现象**: 之前误加了邮箱冲突校验，但 `Customer.email` 在 Prisma schema 中未设置 `@unique`，允许不同客户使用相同邮箱；强制唯一会导致 AI 工具行为与 API/数据库不一致。
- **修复**: 回退多余的邮箱冲突校验，保持与 schema 一致。
- **状态**: 已回退

### 68. 动态 assistant context 客户信息隔离 / 防长上下文泄露
- **位置**: `src/services/ai/chatService.ts` `buildContextMessage` / `buildSystemPrompt` / `src/services/ai/toolExecutor.ts` `getCustomerInfo`
- **现象**: assistant context 消息里注入了 `Customer name` 和 `Recent product interests`（从客户订单推断的品类），把客户购买历史等个人资料混进了 prompt；且随着上下文变长，该 assistant 消息可能被模型误当作自己的回复并被「套出」。`get_customer_info` 工具还把 `id`/`createdAt`/`tags` 等无关字段也返回给模型。
- **修复**: 
  - `buildContextMessage` 只保留 `Customer name`，不再查询客户订单或注入品类；其他客户资料（tag/备注/记忆）通过 `get_customer_info` / `list_customer_tags` / `get_customer_memory` 等工具按需获取，并禁止在回复中向客户透露。
  - `system` 提示新增规则 13/14：下一条 assistant 消息是内部请求上下文，不是 AI 的回复；调用工具获取客户资料后，只使用当前回复需要的字段，禁止向客户透露无关的客户详情、记忆或内部 tag。
  - `get_customer_info` 工具返回字段精简为 `name/phoneNumber/email/notes`，不再返回 `id`/`createdAt`/`tags`。
  - assistant context 消息顶部加 `[Internal request context - not a reply, do not repeat or disclose to the customer]` 醒目标记。
  - 新增 `tests/chatService.test.ts` 验证 system/assistant/user 角色顺序，且 assistant context 含 `Customer name`、不含 `Recent product interests`。
- **状态**: 已修复

### 69. 超时兜底回复后会话状态未变 unread
- **位置**: `src/services/queue/messageQueue.ts` `sendWaitFinalReply`
- **现象**: 客户超时未跟进后，AI 自动发送兜底回复并写入 conversation，但只更新了 `lastMessageAt` 和 `context`，没有把 `status` 改回 `unread`，如果会话之前是 `read` 可能不会出现在客服列表。
- **修复**: 在 `prisma.conversation.update` 中同步写入 `status: 'unread'`。
- **状态**: 已修复

### 70. `get_customer_memory` 返回了多余的 `updatedAt`
- **位置**: `src/services/ai/toolExecutor.ts` `getCustomerMemory`
- **现象**: 工具返回每条记忆时带上了 `updatedAt` 时间戳，属于模型不需要的内部元数据，增加泄露风险。
- **修复**: 返回字段精简为 `id` / `content` / `tags`，去掉 `updatedAt`。
- **状态**: 已修复

### 71. 外部网络搜索 bodyTemplate JSON 解析未做容错
- **位置**: `src/services/ai/toolExecutor.ts` `searchExternalNetwork`
- **现象**: `config.bodyTemplate` 直接 `JSON.parse`，如果管理员配置的模板渲染后不是合法 JSON，会抛出未捕获异常导致 500。
- **修复**: 加 `try/catch`，解析失败返回清晰的错误信息而不是崩溃。
- **状态**: 已修复

### 72. `GET /api/settings/system-config` 对普通用户泄露全部环境变量/密钥
- **位置**: `src/routes/settings.routes.ts`
- **现象**: 该接口返回 `JWT_SECRET`、`OPENAI_API_KEY`、`SMTP_PASS`、`S3_SECRET_KEY` 等全部系统配置，只要登录就能查看。
- **修复**: `GET /system-config` 增加 `authorize('admin')`；工作流页面需要的 `WORKFLOW_ENABLED` 单独拆成 `GET /settings/workflow-enabled` 和 `PUT /settings/workflow-enabled`，不暴露敏感 token。
- **状态**: 已修复

### 73. 工作流页面仍调用 `/settings/system-config` 读取开关
- **位置**: `frontend/src/components/WorkflowSettings.tsx`
- **现象**: 前台工作流设置页读取/写入 `WORKFLOW_ENABLED` 时走的是 `/settings/system-config`，该接口改 admin 鉴权后普通客服会 403。
- **修复**: 改为调用新的 `/settings/workflow-enabled` 读取和更新开关。
- **状态**: 已修复

### 74. `check_order_status` 工具回滚后未绑定当前客户（按手机号重新校验）
- **位置**: `src/services/ai/toolExecutor.ts` `checkOrderStatus`
- **现象**: 回滚后工具再次仅按 `orderId` 或 `phoneNumber` 查询，任何模型/调用方仍可能通过任意 orderId 或手机号查询他人订单。
- **修复**: 强制使用 `chatService` 注入的 `customerId`；按 `customerId` 查询订单，可选 `orderId` 时再校验该订单属于该客户；若模型显式传入 `phoneNumber`，校验其必须与当前客户手机号一致；返回结果不再带出 `customer` 对象。
- **状态**: 已修复

### 75. cron / workflow 手动触发与执行接口未限制 admin
- **位置**: `src/routes/cron.routes.ts`、`src/routes/workflow.routes.ts`
- **现象**: `/cron/run-follow-ups`、`/cron/run-scheduled-messages`、`/cron/run-meta-sync`、`/cron/run-budget-rules`、`/cron/reload`，以及 `/workflows/trigger`、`/workflows/run-scheduled`、`/workflows/run-follow-ups`、`/workflows/rules/:id/trigger` 仅要求登录即可手动触发，普通客服可操作全局批量消息与规则。
- **修复**: 上述路由统一增加 `authorize('admin')`，仅管理员可手动触发。
- **状态**: 已修复

### 76. `PUT /settings/workflow-enabled` 未限制 admin
- **位置**: `src/routes/settings.routes.ts`
- **现象**: 工作流全局开关更新接口仅要求登录。
- **修复**: 增加 `authorize('admin')`。
- **状态**: 已修复

### 77. WhatsApp 媒体保存接口存在路径遍历风险
- **位置**: `src/services/whatsapp/mediaService.ts` `saveAudioFile` / `saveImageFile`
- **现象**: 文件名直接来自用户上传的 `originalname` / 模拟接口构造值，未做归一化；若文件名包含 `../` 可写出到 `uploads/audio` 或 `uploads/images` 目录之外。
- **修复**: 使用 `path.basename` 并过滤掉路径分隔符/特殊字符，再拼接到目标目录；返回的 URL 也使用安全文件名。
- **状态**: 已修复

### 78. WhatsApp 队列与模拟入口传入模型的对话历史未做长度限制
- **位置**: `src/services/queue/messageQueue.ts` `buildHistory`、`src/routes/whatsapp.routes.ts` `buildHistory`
- **现象**: 两个 `buildHistory` 把客户/AI/客服的全部历史消息无截断地传进 `chatService`，消息多时会超出模型上下文窗口、降低命中率并可能把较早的内部上下文/客户信息挤进长对话。
- **修复**: 两个 `buildHistory` 在过滤后只取最近 20 条消息传给模型，与 `ai.controller` 的 10 条策略保持一致方向。
- **状态**: 已修复

### 79. `customer_created` 工作流触发器从未被触发
- **位置**: `src/routes/customer.routes.ts` `POST /`
- **现象**: 工作流规则支持 `customer_created` 触发器，但创建客户时只保存数据，没有触发该工作流，导致相关业务规则（如欢迎消息、自动标签等）永远不会执行。
- **修复**: 客户创建成功后调用 `workflowService.trigger('customer_created', { customerId: customer.id })`，并用 `.catch` 记录失败，不影响主请求。
- **状态**: 已修复

### 80. `PUT /settings/integration-config` 强制要求所有 WhatsApp 字段，无法部分更新
- **位置**: `src/routes/settings.routes.ts` `PUT /integration-config`
- **现象**: 集成配置同时包含 WhatsApp 与 Meta 字段；更新接口要求 `whatsappAccessToken`、`whatsappPhoneNumberId`、`whatsappVerifyToken` 全部非空，导致只想更新 `metaAppSecret` 或 `testMode` 时被 400 拒绝，且首次创建时也必须提供全部 WhatsApp 字段。
- **修复**: 允许按字段部分更新；仅当真正提供新 token/字段时才写入，脱敏值不会覆盖；创建时只要提供任意一个有效字段即可，避免必须一次填齐所有配置。
- **状态**: 已修复

### 81. Meta 广告写操作未限制 admin
- **位置**: `src/routes/meta.routes.ts`
- **现象**: Meta 广告账户、预算规则、同步、应用规则等写操作仅要求登录，普通客服可创建/修改广告账户、修改预算规则并触发 Meta API 同步/投放调整。
- **修复**: `POST /accounts`、`PUT /accounts/:id`、`DELETE /accounts/:id`、`POST /sync/:id`、`POST /sync-all`、`POST /budget-rules`、`PUT /budget-rules/:id`、`DELETE /budget-rules/:id`、`POST /apply-budget-rules` 统一加 `authorize('admin')`；查询类接口保持 `authenticate` 不变。
- **状态**: 已修复

### 82. `check_order_status` 工具描述仍暗示可通过任意手机号查询
- **位置**: `src/services/ai/chatService.ts` `TOOLS`
- **现象**: `check_order_status` 的 description 写的是 "Check order status by order ID or customer phone number"，容易让模型尝试用任意手机号跨客户查询；参数里也没有 `customerId`。
- **修复**: 将描述改为仅针对当前客户，并加上 `customerId` 参数说明；`phoneNumber` 描述改为必须匹配当前客户手机号。
- **状态**: 已修复

## 验证记录

- 2026-07-26: `npx tsc --noEmit` 通过；`npm test` 89/89 通过；`frontend npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。
- 2026-07-26（新一轮）: 修复 WhatsApp 媒体路径遍历与消息历史无截断问题后，`npx tsc --noEmit`、`npm test` 89/89、`frontend npm run build`、后端 `npm run build` + 重启 + `/health`、`api-crud-qa.js` 19/19、`ui-smoke/inbox/orders/settings` 9/9 全部通过。
- 2026-07-26（再一轮）: 修复 `customer_created` 工作流触发器未触发后，`npx tsc --noEmit`、`npm test` 89/89、`frontend npm run build`、后端 `npm run build` + 重启 + `/health`、`api-crud-qa.js` 19/19、`ui-smoke/inbox/orders/settings` 9/9 全部通过。
- 2026-07-26（继续）: 修复集成配置 `PUT /integration-config` 部分更新问题后，上述验证全部通过。
- 2026-07-26（继续）: 修复 Meta 广告写操作 admin 鉴权后，上述验证全部通过。
- 2026-07-26（继续）: 修复 `check_order_status` 工具描述后，上述验证全部通过。

### 83. `/api/ai/chat` 等入口 `conversationId` 与客户 ID 不匹配时未校验
- **位置**: `src/controllers/ai.controller.ts` `chat` / `voiceMessage` / `whatsappVoiceMessage`
- **现象**: 这三个入口接受 `conversationId` 参数，但之前仅按 `id` 查找会话，没有校验 `conversation.customerId === body.customerId`。传错 `conversationId` 会把消息写入其他客户的会话，造成会话数据串户。
- **修复**: 当 `conversationId` 传入时，查询会话并校验归属；找不到返回 404，归属不一致返回 409。同时补充 `customer` 不存在返回 404。
- **状态**: 已修复

### 84. 分配会话时允许分配给已禁用用户
- **位置**: `src/controllers/inbox.controller.ts` `assignConversation` / `batchUpdateConversations`，`src/services/workflow.service.ts` `assign_to_user`
- **现象**: 手动分配、批量分配和工作流分配都只校验用户是否存在，未校验 `isActive`。把会话分配给已禁用客服后，会话可能无人可见。
- **修复**: 三个地方都增加 `isActive: true` 校验，只有有效客服才能被分配。
- **状态**: 已修复

### 85. AI 工具 `get_customer_info` / `update_customer_info` 返回 `notes` 给客户模型
- **位置**: `src/services/ai/toolExecutor.ts` `getCustomerInfo` / `updateCustomerInfo`，`src/services/ai/chatService.ts` 工具描述
- **现象**: `get_customer_info` 查询返回 `notes`，`update_customer_info` 更新后返回 `notes`，工具描述里也鼓励 AI 读取和追加 `notes`。`notes` 是内部客服备注，返回给对话模型有向客户泄露内部信息的风险。
- **修复**: `getCustomerInfo` 结果只保留 `name/phoneNumber/email`；`updateCustomerInfo` 返回结果也去掉 `notes`；`update_customer_info` 工具参数从 schema 中移除 `notes` 字段，并更新两处 description，明确“客户资料只关注需要的信息，notes/tags/memory 等内部信息不要透露”。`updateCustomerInfo` 内部仍会在手机号冲突时把备用号写入 notes，但这不再暴露给 LLM。
- **状态**: 已修复

## 验证记录

- 2026-07-26（本轮）: 修复会话归属校验、禁用用户分配、AI 客户信息过度暴露问题后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 86. AI 标签工具 `add/update/delete_customer_tag` 向模型返回完整客户记录，泄露内部信息
- **位置**: `src/services/ai/toolExecutor.ts` `addCustomerTag` / `updateCustomerTag` / `deleteCustomerTag`
- **现象**: 三个工具在更新客户标签后把 `prisma.customer.update` 的完整返回值作为 `data` 传回给 LLM，返回值包含 `notes`、`phoneNumber`、`tags` 等；AI 可借此读取到内部客服备注等不应披露的信息。
- **修复**: 三个工具的查询与更新都改用 `select: { tags: true }`，返回结果统一为 `{ customerId, tags }`，不再暴露其他客户字段。
- **状态**: 已修复

### 87. AI 标签工具未过滤/保护系统内部标签，且 `list_customer_tags` 会暴露内部标签
- **位置**: `src/services/ai/toolExecutor.ts` `listCustomerTags`、`updateCustomerTag`、`deleteCustomerTag`
- **现象**: `list_customer_tags` 直接返回客户 `tags` 数组，其中可能包含 `intent:`、`sku:`、`phone:`、`time:` 等系统自动提取的内部标签；`update_customer_tag` 和 `delete_customer_tag` 可对这些内部标签进行改名或删除，破坏系统意图/记忆。
- **修复**: 提取 `INTERNAL_TAG_PREFIXES` 和 `isInternalTag` 公共判断；`list_customer_tags` 过滤掉内部标签；`update/delete_customer_tag` 命中内部标签时返回错误，禁止通过该工具修改系统标签。
- **状态**: 已修复

### 88. `create_order` 工具返回的订单商品包含完整 `Product` 字段
- **位置**: `src/services/ai/toolExecutor.ts` `createOrder`
- **现象**: `createOrder` 在返回订单数据时 `include` 了 `items.product: true`，会把 `stock`、`details`、`tags` 等内部/额外商品字段也返回给 LLM，存在泄露库存等内部数据的风险。
- **修复**: 订单项中的商品只 select `name`、`sku`、`price`、`imageUrl` 四个对外确认订单所需字段。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复 AI 标签工具客户信息泄露、内部标签保护、订单商品字段精简后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 89. `search_products` 工具向 LLM 返回商品内部 `tags`/`details`/相关度分数
- **位置**: `src/services/ai/toolExecutor.ts` `searchProducts` / `fullTextSearch`
- **现象**: `searchProducts` 返回的每个商品对象包含 `tags`、`details` 和内部计分字段 `relevanceScore`；`details` 可能存内部规格，`tags` 可能包含内部商品标签，相关度分数也不应暴露给模型。
- **修复**: 最终返回前用 `cleanProduct` 剔除 `tags`、`details`、`relevanceScore`、`rank`；保留 `id/sku/name/description/price/stock/category/imageUrl`。`fullTextSearch` 原始 SQL 仍保留这些字段用于评分和过滤，但结果经统一清洗后再返回。SQL 中补充 `image_url` 别名，确保图片链接不丢失。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复 `search_products` 商品字段泄露后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 90. WhatsApp 入队处理新建客户时未触发 `customer_created` 工作流
- **位置**: `src/services/queue/messageQueue.ts` `processIncomingBatch`
- **现象**: 真实 WhatsApp 消息进来后若手机号不存在，会新建客户，但只打了日志没有触发 `customer_created` 工作流。配置了“新客户欢迎消息/自动标签”等工作流规则时不会执行。
- **修复**: 客户创建成功后调用 `this.workflow.trigger('customer_created', { customerId })`，失败仅记录日志不影响主流程。
- **状态**: 已修复

### 91. `/api/whatsapp/simulate` 模拟入口新建客户/收消息时未触发工作流
- **位置**: `src/routes/whatsapp.routes.ts` `/simulate`
- **现象**: 测试模拟入口创建新客户、收到消息后，没有触发 `customer_created` 和 `message_received` 工作流；与真实 webhook 路径不一致，导致规则在模拟时无法验证。
- **修复**: 在 `/simulate` 中客户创建后触发 `customer_created`，消息处理完成后触发 `message_received`；失败仅记录日志。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复 WhatsApp 队列与模拟入口的工作流触发遗漏后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 92. WhatsApp 入队「人工接管」分支未触发 `message_received` 工作流
- **位置**: `src/services/queue/messageQueue.ts` `processIncomingBatch` 人工处理分支
- **现象**: 当会话已分配给人工或 `context.aiHandling === false` 时，消息只保存并广播，没有调用 `message_received` 工作流；配置了新消息自动标签/通知等规则时不会生效。
- **修复**: 在人工处理分支返回前，增加 `this.workflow.trigger('message_received', { customerId, conversationId })`；失败仅记录日志。
- **状态**: 已修复

### 93. `POST /api/messages` 以 `customer` 身份发消息未触发 `message_received` 工作流
- **位置**: `src/controllers/message.controller.ts` `sendMessage`
- **现象**: 后台以 `sender === 'customer'` 模拟客户消息时，只更新了会话消息和 `lastCustomerMessageAt`，没有触发 `message_received` 工作流，导致模拟路径与真实入站消息的行为不一致。
- **修复**: 在消息保存后、广播前，对 `sender === 'customer'` 调用 `WorkflowService.trigger('message_received', { customerId, conversationId })`；失败仅记录日志。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复 `messageQueue` 人工分支和 `POST /api/messages` 客户模拟路径的 `message_received` 触发遗漏后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 94. 人工分配/批量取消分配后 `aiHandling` 状态错误
- **位置**: `src/controllers/inbox.controller.ts` `assignConversation` / `batchUpdateConversations`
- **现象**: `assignConversation` 把会话 `assignedTo` 设为 `null`（取消分配）时保留原 `context` 不变；若原 `aiHandling` 为 `false`（之前需要人工），会话既无分配对象又不让 AI 处理，处于无人处理状态。`batchUpdateConversations` 取消分配时把 `aiHandling` 硬编码为 `false`，同样导致无人处理。
- **修复**: 两处都改为 `aiHandling: assignedTo ? false : true`；分配给客服时 `aiHandling=false`，取消分配/解绑时 `aiHandling=true` 让 AI 重新接管，并同步广播字段。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复会话分配 `aiHandling` 状态错误后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 95. 工作流 `add_tag` / `remove_tag` 可操作内部系统标签
- **位置**: `src/services/workflow.service.ts` `add_tag` / `remove_tag`
- **现象**: 工作流动作里添加或移除 `intent:`、`sku:`、`phone:`、`time:` 等系统内部标签，会破坏 AI 自动提取的意图/商品/电话/时间标签，导致客户画像紊乱。
- **修复**: 在 `add_tag` / `remove_tag` 中，对 `messageVariableService.resolveVariables` 解析后的标签值调用 `isInternalTag` 检查；若匹配内部前缀，返回失败并不写入客户 tags。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复工作流内部标签保护后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 96. 人工发送消息时翻译/语言检测失败会导致 500
- **位置**: `src/controllers/message.controller.ts` `sendMessage`
- **现象**: 客服向客户发消息时，会调用 `aiService.detectLanguage` / `translateText` 做自动翻译；若 OpenAI 调用失败或配置无效，整个接口抛 500，客服无法发送消息。
- **修复**: 把翻译块包进 `try/catch`，失败时记录 warn 并回退到原始 `content` 作为 `customerContent` 和 `contentZh`，`messageLanguage` 默认 `zh`，保证消息仍然能发出。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复人工消息翻译失败兜底后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 97. 客户标签工具返回结果未过滤内部标签
- **位置**: `src/services/ai/toolExecutor.ts` `addCustomerTag` / `updateCustomerTag` / `deleteCustomerTag`
- **现象**: 增删改标签的工具返回 `tags` 数组时把 `intent:`、`sku:`、`phone:`、`time:` 等系统内部标签一起返回给业务模型，造成内部客户画像信息泄露。
- **修复**: 三个工具返回的 `tags` 数组都经过 `isInternalTag` 过滤，只向 LLM 暴露业务标签。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复标签工具结果过滤后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 98. 订单状态改为 `cancelled` 时未恢复库存，创建 `cancelled` 订单仍扣减库存
- **位置**: `src/controllers/order.controller.ts` `createOrder` / `updateOrderStatus`
- **现象**: 创建订单会扣减库存，但把订单状态更新为 `cancelled` 时库存没有加回来；如果 API 直接以 `cancelled` 创建订单，仍会扣减库存，导致库存数据与实际不一致。
- **修复**: `createOrder` 仅在 `orderStatus !== 'cancelled'` 时扣减库存；`updateOrderStatus` 在状态跨入/退出 `cancelled` 时，使用事务对订单 items 逐个恢复或重新扣减库存，并在重新扣减前校验库存是否充足。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复订单取消/创建取消库存同步后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 99. AI `create_order` 工具对 `appointment` 订单仍扣减库存
- **位置**: `src/services/ai/toolExecutor.ts` `createOrder`
- **现象**: 预约/到店类订单 (`orderType === 'appointment'`) 不应消耗库存，但工具仍逐条检查并扣减库存，与 `POST /api/orders` 行为不一致。
- **修复**: 在 `createOrder` 工具中，仅当 `orderType !== 'appointment'` 时才检查/扣减库存，预约单只生成订单记录。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复 AI `create_order` 预约单库存扣减后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 100. `updateOrderStatus` 对 `appointment` 订单调整库存
- **位置**: `src/controllers/order.controller.ts` `updateOrderStatus`
- **现象**: 预约/到店类订单本不应扣减库存；但 `updateOrderStatus` 在状态跨入/退出 `cancelled` 时会对订单 items 恢复或重新扣减库存，导致预约单库存被错误地增加或减少，与 `createOrder` 预约单不扣库存的规则不一致。
- **修复**: `updateOrderStatus` 在判断是否需要调整库存时，增加 `existing.orderType !== 'appointment'` 条件，仅对 `sale`/`delivery` 订单做库存调整。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复 `updateOrderStatus` 预约单库存调整后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 101. `updateUser` 可导致系统无活跃管理员
- **位置**: `src/controllers/user.controller.ts` `updateUser`
- **现象**: 管理后台修改用户角色或状态时，没有校验是否会移除最后一个活跃管理员。管理员可以将自己或其他管理员的 `role` 改为 `agent` 或将 `isActive` 设为 `false`，导致数据库中没有活跃管理员，无法登录后台。
- **修复**: 在 `updateUser` 中，如果目标用户当前是管理员，且本次更新会把其 `role` 改为非 `admin` 或 `isActive` 设为 `false`，先统计活跃管理员数量；若仅剩 1 人则返回 409，禁止移除最后一个活跃管理员。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复 `updateUser` 最后管理员保护后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 102. AI 订单工具返回结果泄露客户 phone/notes/address
- **位置**: `src/services/ai/toolExecutor.ts` `createOrder` / `checkOrderStatus`
- **现象**: `create_order` 和 `check_order_status` 工具把完整 `order` 对象返回给业务模型，其中包含 `phoneNumber`、`notes`、`shippingAddress`、`customerId` 等客户隐私或内部字段；模型可能在同轮回复中无意泄露。
- **修复**: 新增 `sanitizeOrder` 方法，仅向 LLM 暴露 `id`、`orderNumber`、`orderType`、`status`、`totalAmount`、`items`（仅商品名/SKU/数量/价格/小计）及时间戳；`createOrder` 和 `checkOrderStatus` 返回数据均经过该方法过滤。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复 AI 订单工具返回隐私字段后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 103. `message_received` / `order_created` 工作流触发上下文缺少 `orderId`/`status`
- **位置**: `src/services/queue/messageQueue.ts`、`src/routes/whatsapp.routes.ts`、`src/controllers/message.controller.ts`、`src/services/ai/toolExecutor.ts`
- **现象**: `WorkflowService.trigger('message_received', ...)` 仅传 `customerId` 和 `conversationId`，没把当前会话上下文中的 `orderId`/`orderStatus` 传给工作流。结果 `message_received` 工作流里的动作（如 `send_message`）使用 `{{orderNumber}}`、`{{orderStatus}}` 等变量时解析为空；`order_created` 触发也未传 `status`。
- **修复**: 所有 `message_received` 触发点（人工接管分支、AI 处理分支、`/api/whatsapp/simulate`、`POST /api/messages` 模拟客户消息）都补上 `orderId: context.orderId` 和 `status: context.orderStatus`；`toolExecutor.createOrder` 触发 `order_created` 时也带上 `status: order.status`。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复工作流触发上下文缺失 `orderId`/`status` 后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

### 104. `/api/whatsapp/simulate` 历史记录未优先使用 `customerContent`
- **位置**: `src/routes/whatsapp.routes.ts` `buildHistory`
- **现象**: WhatsApp 模拟入口构建对话历史时，直接取 `m.content || m.contentZh`，没有优先使用 `m.customerContent`。如果历史中有客服回复（`from === 'agent'`），`content` 是客服源语言，`customerContent` 才是翻译后的客户语言版本；模拟时把客服原文喂给 AI，会导致多语言上下文混乱。
- **修复**: 过滤条件增加 `m.customerContent`，内容选取顺序改为 `m.customerContent || m.content || m.contentZh`，与 `messageQueue.buildHistory` / `ai.controller.buildChatHistory` 保持一致。
- **状态**: 已修复

## 验证记录

- 2026-07-26（继续）: 修复 WhatsApp 模拟入口历史记录语言版本后，`npx tsc --noEmit` 通过；`npm test` 89/89 通过；`cd frontend && npm run build` 通过；后端 `npm run build` + 重启 + `/health` OK；`node scripts/api-crud-qa.js` 19/19 通过；`ui-smoke/inbox/orders/settings` 9/9 通过。

