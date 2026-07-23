import prisma from '../config/database';
import { logger } from '../utils/logger';

interface ContextData {
  customerId?: string;
  orderId?: string;
  conversationId?: string;
  [key: string]: any;
}

export class MessageVariableService {
  async resolveVariables(text: string, context: ContextData): Promise<string> {
    let result = text;
    const vars = this.extractVariables(text);

    for (const varName of vars) {
      const value = await this.getVariableValue(varName, context);
      result = result.replace(new RegExp(`\\\\{\\\\{${this.escapeRegex(varName)}\\\\}\\\\}`, 'g'), value);
    }

    return result;
  }

  async resolveTemplateParams(params: any[], context: ContextData): Promise<any[]> {
    if (!Array.isArray(params)) return [];
    return Promise.all(
      params.map(async (p) => {
        if (typeof p === 'string') {
          return this.resolveVariables(p, context);
        }
        if (typeof p === 'object' && p !== null && typeof p.text === 'string') {
          return { ...p, text: await this.resolveVariables(p.text, context) };
        }
        return p;
      })
    );
  }

  private extractVariables(text: string): string[] {
    const matches = text.match(/\\{\\{([\\w.]+)\\}\\}/g);
    if (!matches) return [];
    return [...new Set(matches.map((m) => m.replace(/[{}]/g, '')))];
  }

  private escapeRegex(str: string): string {
    return str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
  }

  private async getVariableValue(varName: string, context: ContextData): Promise<string> {
    if (varName.startsWith('context.')) {
      const key = varName.slice('context.'.length);
      return String(context[key] ?? '');
    }

    switch (varName) {
      case 'customerName':
      case 'customer.name':
        return this.getCustomerName(context.customerId);
      case 'customerPhone':
      case 'customer.phone':
        return this.getCustomerPhone(context.customerId);
      case 'orderNumber':
      case 'order.number':
        return this.getOrderField(context.orderId, 'orderNumber');
      case 'orderStatus':
      case 'order.status':
        return this.getOrderField(context.orderId, 'status');
      case 'consultedSku':
      case 'order.consultedSku':
        return this.getOrderField(context.orderId, 'consultedSku');
      default:
        if (context[varName] !== undefined) {
          return String(context[varName]);
        }
        logger.warn('Unknown template variable', { varName });
        return '';
    }
  }

  private async getCustomerName(customerId?: string): Promise<string> {
    if (!customerId) return '';
    const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { name: true } });
    return customer?.name || '';
  }

  private async getCustomerPhone(customerId?: string): Promise<string> {
    if (!customerId) return '';
    const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { phoneNumber: true } });
    return customer?.phoneNumber || '';
  }

  private async getOrderField(orderId: string | undefined, field: 'orderNumber' | 'status' | 'consultedSku'): Promise<string> {
    if (!orderId) return '';
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { orderNumber: true, status: true, consultedSku: true } });
    if (!order) return '';
    const value = order[field];
    return value ? String(value) : '';
  }
}

export const messageVariableService = new MessageVariableService();
