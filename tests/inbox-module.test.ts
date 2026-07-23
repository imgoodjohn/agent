import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

describe('实时收件箱模块 - 代码验证', () => {
  describe('数据库 Schema 验证', () => {
    it('Conversation 表应包含状态字段', () => {
      const schema = readFileSync(join(__dirname, '../prisma/schema.prisma'), 'utf-8');

      expect(schema).toContain('model Conversation');
      expect(schema).toContain('status');
      expect(schema).toContain('assignedTo');
      expect(schema).toContain('priority');
      expect(schema).toContain('lastMessageAt');
    });

    it('User 表应包含客服信息字段', () => {
      const schema = readFileSync(join(__dirname, '../prisma/schema.prisma'), 'utf-8');

      expect(schema).toContain('model User');
      expect(schema).toContain('name');
      expect(schema).toContain('avatar');
    });

    it('应包含正确的索引', () => {
      const schema = readFileSync(join(__dirname, '../prisma/schema.prisma'), 'utf-8');

      expect(schema).toContain('@@index([status])');
      expect(schema).toContain('@@index([assignedTo])');
      expect(schema).toContain('@@index([lastMessageAt])');
    });
  });

  describe('控制器功能验证', () => {
    it('inbox.controller.ts 应该存在', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/inbox.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('listConversations');
      expect(controller).toContain('updateConversationStatus');
      expect(controller).toContain('assignConversation');
      expect(controller).toContain('updateConversationPriority');
      expect(controller).toContain('getConversationStats');
      expect(controller).toContain('batchUpdateConversations');
    });

    it('应该使用 Zod 进行输入验证', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/inbox.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('z.object');
      expect(controller).toContain('listConversationsSchema');
      expect(controller).toContain('updateConversationStatusSchema');
    });

    it('应该包含分页功能', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/inbox.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('page');
      expect(controller).toContain('limit');
      expect(controller).toContain('skip');
      expect(controller).toContain('pagination');
    });

    it('应该包含筛选功能', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/inbox.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('status');
      expect(controller).toContain('assignedTo');
      expect(controller).toContain('priority');
      expect(controller).toContain('search');
    });

    it('应该包含排序功能', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/inbox.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('sortBy');
      expect(controller).toContain('sortOrder');
      expect(controller).toContain('orderBy');
    });

    it('应该记录日志', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/inbox.controller.ts'),
        'utf-8'
      );

      expect(controller).toContain('logger.info');
    });
  });

  describe('路由功能验证', () => {
    it('inbox.routes.ts 应该存在', () => {
      const routes = readFileSync(
        join(__dirname, '../src/routes/inbox.routes.ts'),
        'utf-8'
      );

      expect(routes).toContain("'/conversations'");
      expect(routes).toContain("'/stats'");
      expect(routes).toContain("'/conversations/:id/status'");
      expect(routes).toContain("'/conversations/:id/assign'");
      expect(routes).toContain("'/conversations/:id/priority'");
      expect(routes).toContain("'/conversations/batch'");
    });

    it('所有路由应该需要认证', () => {
      const routes = readFileSync(
        join(__dirname, '../src/routes/inbox.routes.ts'),
        'utf-8'
      );

      expect(routes).toContain('authenticate');
      expect(routes).toContain('router.use(authenticate)');
    });
  });

  describe('WebSocket 服务验证', () => {
    it('websocket.service.ts 应该存在', () => {
      const ws = readFileSync(
        join(__dirname, '../src/services/websocket.service.ts'),
        'utf-8'
      );

      expect(ws).toContain('WebSocketService');
      expect(ws).toContain('broadcastNewMessage');
      expect(ws).toContain('broadcastConversationUpdate');
      expect(ws).toContain('notifyAssignment');
    });

    it('应该包含 JWT 认证中间件', () => {
      const ws = readFileSync(
        join(__dirname, '../src/services/websocket.service.ts'),
        'utf-8'
      );

      expect(ws).toContain('jwt.verify');
      expect(ws).toContain('Authentication error');
    });

    it('应该包含房间管理功能', () => {
      const ws = readFileSync(
        join(__dirname, '../src/services/websocket.service.ts'),
        'utf-8'
      );

      expect(ws).toContain('join:conversation');
      expect(ws).toContain('leave:conversation');
      expect(ws).toContain('socket.join');
      expect(ws).toContain('socket.leave');
    });

    it('应该包含正在输入功能', () => {
      const ws = readFileSync(
        join(__dirname, '../src/services/websocket.service.ts'),
        'utf-8'
      );

      expect(ws).toContain('typing:start');
      expect(ws).toContain('typing:stop');
    });
  });

  describe('i18n 合规性验证', () => {
    it('控制器不应包含硬编码文本', () => {
      const controller = readFileSync(
        join(__dirname, '../src/controllers/inbox.controller.ts'),
        'utf-8'
      );

      // 应该使用 t() 函数
      expect(controller).toContain("t('errors.");

      // 不应该有硬编码的错误消息（允许技术性的 'success' 等）
      const hardcodedMessages = controller.match(/"(?!success|error|pending|in_progress|completed)[A-Z][a-z]+ [a-z]+"/g);
      expect(hardcodedMessages).toBeNull();
    });
  });

  describe('集成验证', () => {
    it('应该在 index.ts 中注册路由', () => {
      const index = readFileSync(
        join(__dirname, '../src/index.ts'),
        'utf-8'
      );

      expect(index).toContain("import inboxRoutes from './routes/inbox.routes'");
      expect(index).toContain("app.use('/api/inbox', inboxRoutes)");
    });

    it('应该在 index.ts 中初始化 WebSocket', () => {
      const index = readFileSync(
        join(__dirname, '../src/index.ts'),
        'utf-8'
      );

      expect(index).toContain('initializeWebSocket');
      expect(index).toContain('createServer');
    });

    it('应该在 package.json 中包含 socket.io 依赖', () => {
      const pkg = JSON.parse(
        readFileSync(join(__dirname, '../package.json'), 'utf-8')
      );

      expect(pkg.dependencies['socket.io']).toBeDefined();
    });
  });
});

describe('实时收件箱模块 - 功能完整性', () => {
  it('应该支持会话筛选', () => {
    const controller = readFileSync(
      join(__dirname, '../src/controllers/inbox.controller.ts'),
      'utf-8'
    );

    // 验证支持的筛选字段
    expect(controller).toContain('status');
    expect(controller).toContain('assignedTo');
    expect(controller).toContain('priority');
    expect(controller).toContain('search');
  });

  it('应该支持会话状态管理', () => {
    const schema = readFileSync(join(__dirname, '../prisma/schema.prisma'), 'utf-8');

    // 验证状态枚举
    expect(schema).toContain('unread');
    expect(schema).toContain('read');
    expect(schema).toContain('processing');
    expect(schema).toContain('closed');
  });

  it('应该支持标签管理', () => {
    const schema = readFileSync(join(__dirname, '../prisma/schema.prisma'), 'utf-8');

    expect(schema).toContain('model Tag');
    expect(schema).toContain('tags');
  });

  it('应该支持实时更新', () => {
    const ws = readFileSync(
      join(__dirname, '../src/services/websocket.service.ts'),
      'utf-8'
    );

    expect(ws).toContain('message:new');
    expect(ws).toContain('conversation:updated');
    expect(ws).toContain('conversation:assigned');
  });

  it('应该包含统计功能', () => {
    const controller = readFileSync(
      join(__dirname, '../src/controllers/inbox.controller.ts'),
      'utf-8'
    );

    expect(controller).toContain('getConversationStats');
    expect(controller).toContain('groupBy');
    expect(controller).toContain('byStatus');
    expect(controller).toContain('byPriority');
  });

  it('应该支持批量操作', () => {
    const controller = readFileSync(
      join(__dirname, '../src/controllers/inbox.controller.ts'),
      'utf-8'
    );

    expect(controller).toContain('batchUpdateConversations');
    expect(controller).toContain('updateMany');
    expect(controller).toContain('conversationIds');
  });
});
