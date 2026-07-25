const http = require('http');

const TARGET = process.env.LOAD_TEST_TARGET || 'http://localhost:3000';
const CONCURRENCY = parseInt(process.env.LOAD_TEST_CONCURRENCY || '100', 10);
const REQUESTS = parseInt(process.env.LOAD_TEST_REQUESTS || '1000', 10);
const PATH = process.env.LOAD_TEST_PATH || '/health';
const TOKEN = process.env.LOAD_TEST_TOKEN || '';

const url = new URL(TARGET + PATH);
const agent = new http.Agent({ keepAlive: true, maxSockets: CONCURRENCY });

function requestOnce() {
  return new Promise((resolve, reject) => {
    const headers = { Connection: 'keep-alive' };
    if (TOKEN) {
      headers['Authorization'] = `Bearer ${TOKEN}`;
    }
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port || 80,
        path: url.pathname + url.search,
        method: 'GET',
        agent,
        headers,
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

  for (let i = 0; i < REQUESTS; i += CONCURRENCY) {
    const batchSize = Math.min(CONCURRENCY, REQUESTS - i);
    const batch = Array.from({ length: batchSize }, () =>
      requestOnce()
        .then((result) => {
          if (result.status === 200) completed++;
          else errors++;
        })
        .catch(() => {
          errors++;
        })
    );
    await Promise.all(batch);
  }

  const duration = Date.now() - start;
  const rps = ((REQUESTS / duration) * 1000).toFixed(2);

  agent.destroy();

  console.log(`Target: ${TARGET}${PATH}`);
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
