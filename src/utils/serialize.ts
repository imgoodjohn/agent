import { Prisma } from '@prisma/client';

export function serializeDecimals<T>(obj: T): any {
  if (obj instanceof Prisma.Decimal) {
    return obj.toNumber();
  }

  if (obj instanceof Date) {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(serializeDecimals);
  }

  if (obj && typeof obj === 'object') {
    const result: any = {};
    for (const [key, value] of Object.entries(obj as Record<string, any>)) {
      result[key] = serializeDecimals(value);
    }
    return result;
  }

  return obj;
}
