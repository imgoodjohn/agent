import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

describe('AI问答与翻译模块 - 代码验证', () => {
  describe('AIService 验证', () => {
    it('aiService.ts 应该存在并包含核心方法', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/aiService.ts'),
        'utf-8'
      );

      expect(service).toContain('class AIService');
      expect(service).toContain('callOllama');
      expect(service).toContain('callOpenAI');
      expect(service).toContain('detectLanguage');
      expect(service).toContain('voiceToText');
    });

    it('应该支持 Ollama API 调用', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/aiService.ts'),
        'utf-8'
      );

      expect(service).toContain('/api/chat');
      expect(service).toContain('model');
      expect(service).toContain('messages');
      expect(service).toContain('tools');
      expect(service).toContain('temperature');
    });

    it('应该支持 OpenAI API 调用', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/aiService.ts'),
        'utf-8'
      );

      expect(service).toContain('https://api.openai.com/v1/chat/completions');
      expect(service).toContain('Authorization');
      expect(service).toContain('Bearer');
    });

    it('应该从数据库读取配置', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/aiService.ts'),
        'utf-8'
      );

      expect(service).toContain('prisma.aiConfig.findFirst');
      expect(service).toContain('isActive');
      expect(service).toContain('purpose');
    });

    it('应该支持 Whisper 语音转文字', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/aiService.ts'),
        'utf-8'
      );

      expect(service).toContain('voiceToText');
      expect(service).toContain('whisper');
      expect(service).toContain('transcribe');
    });

    it('应该包含日志记录', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/aiService.ts'),
        'utf-8'
      );

      expect(service).toContain('logger.debug');
      expect(service).toContain('logger.info');
      expect(service).toContain('logger.error');
    });
  });

  describe('ToolExecutor 验证', () => {
    it('toolExecutor.ts 应该存在并包含所有工具', () => {
      const executor = readFileSync(
        join(__dirname, '../src/services/ai/toolExecutor.ts'),
        'utf-8'
      );

      expect(executor).toContain('class ToolExecutor');
      expect(executor).toContain('searchProducts');
      expect(executor).toContain('checkOrderStatus');
      expect(executor).toContain('searchKnowledgeBase');
      expect(executor).toContain('createOrder');
      expect(executor).toContain('addCustomerTag');
    });

    it('应该支持商品搜索', () => {
      const executor = readFileSync(
        join(__dirname, '../src/services/ai/toolExecutor.ts'),
        'utf-8'
      );

      expect(executor).toContain('prisma.productExtended.findMany');
      expect(executor).toContain('query');
      expect(executor).toContain('category');
      expect(executor).toContain('sku');
    });

    it('应该支持订单状态查询', () => {
      const executor = readFileSync(
        join(__dirname, '../src/services/ai/toolExecutor.ts'),
        'utf-8'
      );

      expect(executor).toContain('prisma.order.findMany');
      expect(executor).toContain('orderId');
      expect(executor).toContain('phoneNumber');
    });

    it('应该支持知识库搜索', () => {
      const executor = readFileSync(
        join(__dirname, '../src/services/ai/toolExecutor.ts'),
        'utf-8'
      );

      expect(executor).toContain('prisma.knowledgeArticle.findMany');
      expect(executor).toContain('title');
      expect(executor).toContain('content');
      expect(executor).toContain('keywords');
    });

    it('应该支持创建订单', () => {
      const executor = readFileSync(
        join(__dirname, '../src/services/ai/toolExecutor.ts'),
        'utf-8'
      );

      expect(executor).toContain('prisma.order.create');
      expect(executor).toContain('totalAmount');
      expect(executor).toContain('stock');
      expect(executor).toContain('decrement');
    });

    it('应该返回统一的结果格式', () => {
      const executor = readFileSync(
        join(__dirname, '../src/services/ai/toolExecutor.ts'),
        'utf-8'
      );

      expect(executor).toContain('ToolResult');
      expect(executor).toContain('success');
      expect(executor).toContain('data');
      expect(executor).toContain('error');
    });
  });

  describe('ChatService 验证', () => {
    it('chatService.ts 应该存在并包含核心功能', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/chatService.ts'),
        'utf-8'
      );

      expect(service).toContain('class ChatService');
      expect(service).toContain('chat');
      expect(service).toContain('handleVoiceMessage');
      expect(service).toContain('buildSystemPrompt');
    });

    it('应该定义所有工具', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/chatService.ts'),
        'utf-8'
      );

      expect(service).toContain('const TOOLS');
      expect(service).toContain('search_products');
      expect(service).toContain('check_order_status');
      expect(service).toContain('search_knowledge_base');
      expect(service).toContain('create_order');
      expect(service).toContain('add_customer_tag');
    });

    it('应该实现 Tool Call Loop', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/chatService.ts'),
        'utf-8'
      );

      expect(service).toContain('while');
      expect(service).toContain('tool_calls');
      expect(service).toContain('maxIterations');
      expect(service).toContain('iteration');
    });

    it('应该支持语言检测', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/chatService.ts'),
        'utf-8'
      );

      expect(service).toContain('detectLanguage');
      expect(service).toContain('language');
    });

    it('应该支持中文翻译（由LLM直接生成）', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/chatService.ts'),
        'utf-8'
      );

      expect(service).toContain('contentZh');
      expect(service).toContain('message_zh');
      // 验证由LLM直接生成双语输出
      expect(service).toContain('parsedResponse.message_zh');
    });

    it('系统提示应强调使用客户语言回复', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/chatService.ts'),
        'utf-8'
      );

      expect(service).toContain('ALWAYS respond in the customer');
      expect(service).toContain('MUST be in JSON format');
      expect(service).toContain('message_zh');
    });

    it('应该包含客户上下文信息', () => {
      const service = readFileSync(
        join(__dirname, '../src/services/ai/chatService.ts'),
        'utf-8'
      );

      expect(service).toContain('Customer Info');
      expect(service).toContain('phoneNumber');
      expect(service).toContain('tags');
      expect(service).toContain('orders');
    });
  });

  describe('AI Controller 验证', () => {
    it('ai.controller.ts 应该存在并包含所有端点', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/ai.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('chat');
      expect(controller).toContain('voiceMessage');
      expect(controller).toContain('whatsappVoiceMessage');
    });

    it('应该使用 Zod 进行输入验证', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/ai.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('z.object');
      expect(controller).toContain('chatSchema');
      expect(controller).toContain('voiceSchema');
      expect(controller).toContain('whatsappVoiceSchema');
    });

    it('应该保存消息到数据库', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/ai.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('prisma.conversation.create');
      expect(controller).toContain('prisma.conversation.update');
      expect(controller).toContain('messages');
    });

    it('应该广播 WebSocket 事件', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/ai.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('getWebSocketService');
      expect(controller).toContain('broadcastNewMessage');
      expect(controller).toContain('broadcastConversationUpdate');
    });

    it('应该处理需要人工介入的情况', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/ai.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('requiresHuman');
      expect(controller).toContain("status: 'processing'");
    });

    it('应该自动添加建议的标签', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/ai.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('suggestedTags');
      expect(controller).toContain('prisma.customer.update');
      expect(controller).toContain('tags');
    });
  });

  describe('AI Routes 验证', () => {
    it('ai.routes.ts 应该存在', () => {
      const routes = readFileSync(
        join(__dirname, '../src/routes/ai.routes.ts'),
        'utf-8'
      );

      expect(routes).toContain("'/chat'");
      expect(routes).toContain("'/voice'");
      expect(routes).toContain("'/whatsapp/voice'");
    });

    it('应该配置 multer 用于文件上传', () => {
      const routes = readFileSync(
        join(__dirname, '../src/routes/ai.routes.ts'),
        'utf-8'
      );

      expect(routes).toContain('multer');
      expect(routes).toContain('memoryStorage');
      expect(routes).toContain('fileFilter');
      expect(routes).toContain('audio/ogg');
    });

    it('所有路由应该需要认证', () => {
      const routes = readFileSync(
        join(__dirname, '../src/routes/ai.routes.ts'),
        'utf-8'
      );

      expect(routes).toContain('authenticate');
      expect(routes).toContain('router.use(authenticate)');
    });

    it('应该限制上传文件大小', () => {
      const routes = readFileSync(
        join(__dirname, '../src/routes/ai.routes.ts'),
        'utf-8'
      );

      expect(routes).toContain('fileSize');
      expect(routes).toContain('10 * 1024 * 1024'); // 10MB
    });
  });

  describe('集成验证', () => {
    it('应该在 index.ts 中注册 AI 路由', () => {
      const index = readFileSync(
        join(__dirname, '../src/index.ts'),
        'utf-8'
      );

      expect(index).toContain("import aiRoutes from './routes/ai.routes'");
      expect(index).toContain("app.use('/api/ai', aiRoutes)");
    });

    it('应该在 package.json 中包含 multer 依赖', () => {
      const pkg = JSON.parse(
        readFileSync(join(__dirname, '../package.json'), 'utf-8')
      );

      expect(pkg.dependencies['multer']).toBeDefined();
    });
  });
});

describe('AI问答与翻译模块 - 功能完整性', () => {
  it('应该支持多语言检测', () => {
    const service = readFileSync(
      join(__dirname, '../src/services/ai/aiService.ts'),
      'utf-8'
    );

    const validLangs = ['en', 'zh', 'ar', 'es', 'fr', 'de', 'ja', 'ko', 'pt', 'ru'];
    validLangs.forEach((lang) => {
      expect(service).toContain(`'${lang}'`);
    });
  });

  it('应该支持 Tool Call Loop（最多5次迭代）', () => {
    const service = readFileSync(
      join(__dirname, '../src/services/ai/chatService.ts'),
      'utf-8'
    );

    expect(service).toContain('maxIterations = 5');
    expect(service).toContain('iteration < this.maxIterations');
  });

  it('应该支持语音转文字', () => {
    const service = readFileSync(
      join(__dirname, '../src/services/ai/aiService.ts'),
      'utf-8'
    );

    expect(service).toContain('voiceToText');
    expect(service).toContain('audioBuffer: Buffer');
  });

  it('翻译应由LLM直接生成', () => {
    const chatService = readFileSync(
      join(__dirname, '../src/services/ai/chatService.ts'),
      'utf-8'
    );

    // 验证LLM输出包含双语
    expect(chatService).toContain('contentZh');
    expect(chatService).toContain('message_zh');
    expect(chatService).toContain('parsedResponse.message_zh');
  });

  it('LLM 应直接输出双语回复', () => {
    const chatService = readFileSync(
      join(__dirname, '../src/services/ai/chatService.ts'),
      'utf-8'
    );

    // 验证系统提示要求LLM输出JSON格式
    expect(chatService).toContain('MUST be in JSON format');
    expect(chatService).toContain('message');
    expect(chatService).toContain('message_zh');
  });

  it('应该支持所有5个工具', () => {
    const executor = readFileSync(
      join(__dirname, '../src/services/ai/toolExecutor.ts'),
      'utf-8'
    );

    const tools = [
      'search_products',
      'check_order_status',
      'search_knowledge_base',
      'create_order',
      'add_customer_tag',
    ];

    tools.forEach((tool) => {
      expect(executor).toContain(tool);
    });
  });

  it('应该包含错误处理', () => {
    const service = readFileSync(
      join(__dirname, '../src/services/ai/aiService.ts'),
      'utf-8'
    );

    expect(service).toContain('try {');
    expect(service).toContain('catch');
    expect(service).toContain('logger.error');
  });
});
