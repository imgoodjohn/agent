## LLM Tool Call 实现示例

### 后端实现

```typescript
// src/services/ai/toolExecutor.ts
import prisma from '../../config/database';

export class ToolExecutor {
  async searchProducts(params: { query: string; limit?: number }) {
    const { query, limit = 5 } = params;
    
    const products = await prisma.product.findMany({
      where: {
        OR: [
          { name: { contains: query, mode: 'insensitive' } },
          { sku: { contains: query, mode: 'insensitive' } }
        ]
      },
      take: limit,
      select: {
        id: true,
        sku: true,
        name: true,
        details: true
      }
    });
    
    return {
      success: true,
      result: products
    };
  }

  async checkOrderStatus(params: { order_id: string; phone_number?: string }) {
    const { order_id, phone_number } = params;
    
    const order = await prisma.order.findUnique({
      where: { id: order_id },
      include: {
        customer: {
          select: { phoneNumber: true }
        },
        product: {
          select: { name: true, sku: true }
        }
      }
    });
    
    if (!order) {
      return { success: false, error: 'Order not found' };
    }
    
    // 验证手机号（如果提供）
    if (phone_number && order.customer.phoneNumber !== phone_number) {
      return { success: false, error: 'Phone number mismatch' };
    }
    
    return {
      success: true,
      result: {
        order_id: order.id,
        status: order.orderStatus,
        product: order.product.name,
        created_at: order.createdAt
      }
    };
  }

  async searchKnowledgeBase(params: { query: string; top_k?: number }) {
    const { query, top_k = 3 } = params;
    
    // TODO: 实现 RAG 向量搜索
    // 这里是简化示例
    const results = [
      {
        question: "如何退货？",
        answer: "您可以在收到商品后7天内申请退货...",
        relevance: 0.95
      }
    ];
    
    return {
      success: true,
      result: results.slice(0, top_k)
    };
  }

  async createOrder(params: { customer_id: string; product_id: string; quantity: number }) {
    const { customer_id, product_id, quantity } = params;
    
    const order = await prisma.order.create({
      data: {
        customerId: customer_id,
        productId: product_id,
        orderStatus: 'pending'
      },
      include: {
        product: true
      }
    });
    
    return {
      success: true,
      result: {
        order_id: order.id,
        product: order.product.name,
        status: order.orderStatus
      }
    };
  }

  async addCustomerTag(params: { customer_id: string; tag: string }) {
    const { customer_id, tag } = params;
    
    const customer = await prisma.customer.findUnique({
      where: { id: customer_id }
    });
    
    if (!customer) {
      return { success: false, error: 'Customer not found' };
    }
    
    const tags = (customer.tags as string[]) || [];
    if (!tags.includes(tag)) {
      tags.push(tag);
    }
    
    await prisma.customer.update({
      where: { id: customer_id },
      data: { tags }
    });
    
    return {
      success: true,
      result: { tags }
    };
  }

  async executeTool(toolName: string, parameters: any) {
    switch (toolName) {
      case 'search_products':
        return this.searchProducts(parameters);
      case 'check_order_status':
        return this.checkOrderStatus(parameters);
      case 'search_knowledge_base':
        return this.searchKnowledgeBase(parameters);
      case 'create_order':
        return this.createOrder(parameters);
      case 'add_customer_tag':
        return this.addCustomerTag(parameters);
      default:
        return { success: false, error: `Unknown tool: ${toolName}` };
    }
  }
}
```

### LLM 处理流程

```typescript
// src/services/ai/chatService.ts
import axios from 'axios';
import { ToolExecutor } from './toolExecutor';

interface MessageResponse {
  messages: string[];
  language: string;
  intent: string;
  confidence: number;
  suggested_tags?: string[];
  requires_human?: boolean;
  context_update?: Record<string, any>;
}

export class ChatService {
  private toolExecutor = new ToolExecutor();
  
  async processMessage(
    customerMessage: string,
    customerId: string,
    conversationContext: any
  ): Promise<MessageResponse> {
    const maxIterations = 5; // 防止无限循环
    let iteration = 0;
    let messages: any[] = [
      { role: 'system', content: this.getSystemPrompt(conversationContext) },
      { role: 'user', content: customerMessage }
    ];
    
    // Tool Call Loop
    while (iteration < maxIterations) {
      iteration++;
      
      // 调用 LLM
      const llmResponse = await this.callLLM(messages);
      
      // 检查是否有 tool calls
      if (!llmResponse.tool_calls || llmResponse.tool_calls.length === 0) {
        // 没有 tool call，返回最终回复
        return this.parseResponse(llmResponse.content);
      }
      
      // 执行所有 tool calls
      for (const toolCall of llmResponse.tool_calls) {
        const toolResult = await this.toolExecutor.executeTool(
          toolCall.function.name,
          JSON.parse(toolCall.function.arguments)
        );
        
        // 将 tool 结果添加到消息历史
        messages.push({
          role: 'assistant',
          content: null,
          tool_calls: [toolCall]
        });
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: JSON.stringify(toolResult)
        });
      }
    }
    
    throw new Error('Max tool call iterations exceeded');
  }
  
  private async callLLM(messages: any[]): Promise<any> {
    // 使用 Ollama 或 OpenAI
    const config = await this.getAIConfig();
    
    if (config.provider === 'ollama') {
      return this.callOllama(messages, config);
    } else {
      return this.callOpenAI(messages, config);
    }
  }
  
  private async callOllama(messages: any[], config: any): Promise<any> {
    const response = await axios.post(`${config.api_url}/api/chat`, {
      model: config.model_name,
      messages,
      tools: this.getToolDefinitions(),
      stream: false
    });
    
    return response.data.message;
  }
  
  private async callOpenAI(messages: any[], config: any): Promise<any> {
    const response = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: config.model_name,
        messages,
        tools: this.getToolDefinitions(),
        tool_choice: 'auto'
      },
      {
        headers: {
          'Authorization': `Bearer ${config.api_key}`,
          'Content-Type': 'application/json'
        }
      }
    );
    
    return response.data.choices[0].message;
  }
  
  private getToolDefinitions() {
    return [
      {
        type: 'function',
        function: {
          name: 'search_products',
          description: 'Search for products by name or SKU',
          parameters: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Search query' },
              limit: { type: 'number', description: 'Max results', default: 5 }
            },
            required: ['query']
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'check_order_status',
          description: 'Check order status by order ID',
          parameters: {
            type: 'object',
            properties: {
              order_id: { type: 'string' },
              phone_number: { type: 'string', description: 'Optional verification' }
            },
            required: ['order_id']
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'search_knowledge_base',
          description: 'Search FAQ and documentation',
          parameters: {
            type: 'object',
            properties: {
              query: { type: 'string' },
              top_k: { type: 'number', default: 3 }
            },
            required: ['query']
          }
        }
      }
    ];
  }
  
  private getSystemPrompt(context: any): string {
    return `You are a professional customer service AI assistant.

CRITICAL: Respond in the same language as the customer's message.

Customer Context:
${JSON.stringify(context, null, 2)}

Use available tools to help answer questions. Return responses in this JSON format:
{
  "messages": ["msg1", "msg2"],
  "language": "en",
  "intent": "inquiry",
  "confidence": 0.95
}`;
  }
  
  private parseResponse(content: string): MessageResponse {
    try {
      const parsed = JSON.parse(content);
      return {
        messages: parsed.messages || [content],
        language: parsed.language || 'en',
        intent: parsed.intent || 'other',
        confidence: parsed.confidence || 0.5,
        suggested_tags: parsed.suggested_tags,
        requires_human: parsed.requires_human
      };
    } catch {
      // 如果解析失败，返回原始内容
      return {
        messages: [content],
        language: 'en',
        intent: 'other',
        confidence: 0.5
      };
    }
  }
  
  private async getAIConfig() {
    const config = await prisma.aiConfig.findFirst({
      where: {
        isActive: true,
        purpose: 'chat'
      }
    });
    
    return config || {
      provider: 'ollama',
      api_url: process.env.OLLAMA_API_URL,
      model_name: process.env.OLLAMA_MODEL
    };
  }
}
```

### 前端示例（客服界面）

```typescript
// 客服界面显示
interface MessageDisplay {
  originalText: string;      // 客户原始语言
  translatedText: string;    // 中文翻译（仅显示）
  language: string;          // 语言代码
  timestamp: string;
}

// 实时翻译显示
async function displayMessage(message: string, language: string) {
  // 显示原文
  appendMessage(message, language);
  
  // 如果不是中文，显示翻译
  if (language !== 'zh') {
    const translated = await translateToChinese(message, language);
    appendTranslation(translated);
  }
}
```
