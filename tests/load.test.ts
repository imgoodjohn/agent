import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../src/index';

describe('Load test', () => {
  it('should handle 100 concurrent /health requests', async () => {
    const promises = Array.from({ length: 100 }, () =>
      request(app).get('/health')
    );
    const responses = await Promise.all(promises);

    const successCount = responses.filter((r) => r.status === 200).length;
    expect(successCount).toBe(100);
  });
});
