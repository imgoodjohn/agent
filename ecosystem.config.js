module.exports = {
  apps: [{
    name: 'whatsapp-ai-service',
    script: './dist/index.js',
    instances: 'max',
    exec_mode: 'cluster',
    env: {
      NODE_ENV: 'production',
    },
    max_memory_restart: '1G',
    min_uptime: '10s',
    max_restarts: 10,
  }],
};
