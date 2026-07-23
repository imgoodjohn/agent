import prisma from '../src/config/database';
import { ToolExecutor } from '../src/services/ai/toolExecutor';

const CONCURRENCY = parseInt(process.env.DB_LOAD_CONCURRENCY || '50', 10);
const REQUESTS = parseInt(process.env.DB_LOAD_REQUESTS || '500', 10);

async function run() {
  await prisma.$connect();
  const executor = new ToolExecutor();

  // Seed test products
  const baseSku = `LOAD-${Date.now()}`;
  const products = await Promise.all(
    Array.from({ length: 100 }).map((_, i) =>
      prisma.product.create({
        data: {
          sku: `${baseSku}-${i}`,
          name: `Load Test Product ${i}`,
          description: `A durable product for load testing with keyword ${i % 10}`,
          price: 10 + i,
          stock: 100,
          category: i % 2 === 0 ? 'electronics' : 'home',
          tags: ['loadtest', `tag-${i % 10}`],
        },
      })
    )
  );

  const queries = ['load', 'product', 'electronics', 'tag-5', `${baseSku}-42`];

  const start = Date.now();
  let completed = 0;
  let errors = 0;

  for (let i = 0; i < REQUESTS; i += CONCURRENCY) {
    const batchSize = Math.min(CONCURRENCY, REQUESTS - i);
    const batch = Array.from({ length: batchSize }, (_, idx) => {
      const query = queries[(i + idx) % queries.length];
      return executor
        .searchProducts({ query, limit: 10 })
        .then((result) => {
          if (result.success) completed++;
          else errors++;
        })
        .catch(() => errors++);
    });
    await Promise.all(batch);
  }

  const duration = Date.now() - start;
  const rps = ((REQUESTS / duration) * 1000).toFixed(2);

  console.log(`DB product search load test`);
  console.log(`Requests: ${REQUESTS}`);
  console.log(`Concurrency: ${CONCURRENCY}`);
  console.log(`Duration: ${duration}ms`);
  console.log(`RPS: ${rps}`);
  console.log(`Success: ${completed}`);
  console.log(`Errors: ${errors}`);

  // Cleanup
  await prisma.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await prisma.$disconnect();

  process.exit(errors > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
