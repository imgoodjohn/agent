const http = require('http');

const TARGET = process.env.LOAD_TEST_TARGET || 'http://localhost:3000';
const CONCURRENCY = parseInt(process.env.LOAD_TEST_CONCURRENCY || '100', 10);
const REQUESTS = parseInt(process.env.LOAD_TEST_REQUESTS || '1000', 10);

const url = new URL(TARGET);

function requestOnce() {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port || 80,
        path: '/health',
        method: 'GET',
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, data }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function run() {
  const start = Date.now();
  let completed = 0;
  let errors = 0;
  const queue = [];

  for (let i = 0; i < REQUESTS; i++) {
    const p = requestOnce()
      .then((result) => {
        if (result.status === 200) completed++;
        else errors++;
      })
      .catch(() => {
        errors++;
      });

    queue.push(p);

    if (queue.length >= CONCURRENCY) {
      await Promise.race(queue);
      const idx = queue.findIndex((x) => x === p);
      if (idx >= 0) queue.splice(idx, 1);
    }
  }

  await Promise.all(queue);

  const duration = Date.now() - start;
  const rps = ((REQUESTS / duration) * 1000).toFixed(2);

  console.log(`Requests: ${REQUESTS}`);
  console.log(`Concurrency: ${CONCURRENCY}`);
  console.log(`Duration: ${duration}ms`);
  console.log(`RPS: ${rps}`);
  console.log(`Success: ${completed}`);
  console.log(`Errors: ${errors}`);

  if (errors > 0) {
    process.exit(1);
  }
}

run();
