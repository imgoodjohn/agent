import NodeCache from 'node-cache';

export const appCache = new NodeCache({
  stdTTL: 60,
  checkperiod: 120,
  useClones: false,
});

export const cache = appCache;

export function cached<T>(key: string, ttl: number, factory: () => Promise<T>): Promise<T> {
  const cached = appCache.get<T>(key);
  if (cached !== undefined) return Promise.resolve(cached);
  return factory().then((result) => {
    appCache.set(key, result, ttl);
    return result;
  });
}

export function cacheKey(prefix: string, params: Record<string, any>): string {
  return `${prefix}:${JSON.stringify(params)}`;
}

export function invalidate(key: string): void {
  appCache.del(key);
}
