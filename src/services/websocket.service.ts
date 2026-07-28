import { Server as SocketIOServer } from 'socket.io';
import { Server as HTTPServer } from 'http';
import jwt from 'jsonwebtoken';
import { logger } from '../utils/logger';
import { getEnv } from '../config/system';

export class WebSocketService {
  private io: SocketIOServer;
  private connectedUsers: Map<string, string> = new Map(); // userId -> socketId

  constructor(server: HTTPServer) {
    this.io = new SocketIOServer(server, {
      cors: {
        origin: getEnv('FRONTEND_URL') || true,
        credentials: true,
      },
    });

    this.setupMiddleware();
    this.setupEventHandlers();
  }

  private setupMiddleware() {
    // JWT 认证中间件
    this.io.use((socket: any, next) => {
      try {
        const token = socket.handshake.auth.token;

        if (!token) {
          return next(new Error('Authentication error'));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
          userId: string;
          role: string;
        };

        socket.userId = decoded.userId;
        socket.userRole = decoded.role;
        next();
      } catch (error) {
        next(new Error('Authentication error'));
      }
    });
  }

  private setupEventHandlers() {
    this.io.on('connection', (socket: any) => {
      logger.info('WebSocket client connected', {
        socketId: socket.id,
        userId: socket.userId,
      });

      // 记录用户连接
      this.connectedUsers.set(socket.userId, socket.id);

      // 加入个人房间
      socket.join(`user:${socket.userId}`);

      // 通知用户上线
      this.broadcastUserStatus(socket.userId, true);

      // 监听加入会话房间
      socket.on('join:conversation', (conversationId: string) => {
        socket.join(`conversation:${conversationId}`);
        logger.debug('User joined conversation room', {
          userId: socket.userId,
          conversationId,
        });
      });

      // 监听离开会话房间
      socket.on('leave:conversation', (conversationId: string) => {
        socket.leave(`conversation:${conversationId}`);
        logger.debug('User left conversation room', {
          userId: socket.userId,
          conversationId,
        });
      });

      // 监听正在输入
      socket.on('typing:start', (conversationId: string) => {
        socket.to(`conversation:${conversationId}`).emit('user:typing', {
          userId: socket.userId,
          conversationId,
        });
      });

      // 监听停止输入
      socket.on('typing:stop', (conversationId: string) => {
        socket.to(`conversation:${conversationId}`).emit('user:stop-typing', {
          userId: socket.userId,
          conversationId,
        });
      });

      // 断开连接
      socket.on('disconnect', () => {
        logger.info('WebSocket client disconnected', {
          socketId: socket.id,
          userId: socket.userId,
        });

        this.connectedUsers.delete(socket.userId);
        this.broadcastUserStatus(socket.userId, false);
      });
    });
  }

  // 广播新消息
  public broadcastNewMessage(conversationId: string, message: any) {
    this.io.to(`conversation:${conversationId}`).emit('message:new', {
      conversationId,
      message,
    });

    logger.debug('Broadcast new message', { conversationId });
  }

  // 广播会话状态更新
  public broadcastConversationUpdate(conversationId: string, update: any) {
    this.io.emit('conversation:updated', {
      conversationId,
      update,
    });

    logger.debug('Broadcast conversation update', { conversationId });
  }

  // 通知用户被分配会话
  public notifyAssignment(userId: string, conversation: any) {
    const socketId = this.connectedUsers.get(userId);
    if (socketId) {
      this.io.to(`user:${userId}`).emit('conversation:assigned', {
        conversation,
      });

      logger.debug('Notified user of assignment', { userId });
    }
  }

  // 广播用户在线状态
  private broadcastUserStatus(userId: string, isOnline: boolean) {
    this.io.emit('user:status', {
      userId,
      isOnline,
    });
  }

  // 获取在线用户数
  public getOnlineUsersCount(): number {
    return this.connectedUsers.size;
  }

  // 获取在线用户列表
  public getOnlineUsers(): string[] {
    return Array.from(this.connectedUsers.keys());
  }

  // 向特定用户发送消息
  public sendToUser(userId: string, event: string, data: any) {
    this.io.to(`user:${userId}`).emit(event, data);
  }

  // 向所有客服发送通知
  public broadcastToAgents(event: string, data: any) {
    this.io.emit(event, data);
  }

  // 向所有在线客服广播（用于待接管会话通知）
  public broadcastToAllAgents(event: string, data: any) {
    // 发送给所有已认证的连接
    this.io.emit(event, data);
    logger.debug('Broadcast to all agents', { event, onlineCount: this.connectedUsers.size });
  }

  // 广播 WhatsApp API 健康状态变更
  public broadcastHealthStatus(status: string, faultType?: string, errorMessage?: string) {
    this.io.emit('whatsapp:health:changed', { status, faultType, errorMessage, timestamp: new Date().toISOString() });
    logger.debug('Broadcast WhatsApp health status', { status, faultType });
  }
}

// 导出单例
let webSocketService: WebSocketService | null = null;

export const initializeWebSocket = (server: HTTPServer): WebSocketService => {
  if (!webSocketService) {
    webSocketService = new WebSocketService(server);
  }
  return webSocketService;
};

export const getWebSocketService = (): WebSocketService | null => {
  return webSocketService || null;
};
