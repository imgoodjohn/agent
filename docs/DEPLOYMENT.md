# 部署指南

## 环境要求

- Node.js 18+
- PostgreSQL 14+，且已安装 `pgvector` 扩展
- Redis（可选，用于消息队列共享）
- 域名 + SSL 证书（生产环境）

## 环境变量

复制 `.env.example` 到 `.env` 并填写：

```bash
DATABASE_URL=postgresql://user:pass@localhost:5432/whatsapp_ai_service
JWT_SECRET=your_jwt_secret
OPENAI_API_KEY=sk-...
ADMIN_EMAIL=admin@example.com
```

## Docker 部署

```bash
# 构建并启动
docker-compose up --build -d
```

## 手动部署

```bash
npm ci
# 安装 pgvector 扩展（PostgreSQL 14 示例）
# 若 apt 无包，请从源码编译 v0.7.x 并 make install
PGPASSWORD=pass psql -U user -h localhost -d whatsapp_ai_service -c "CREATE EXTENSION IF NOT EXISTS vector;"

npx prisma migrate deploy
npx prisma generate
npm run build
npm start
```

## Meta / WhatsApp 配置

1. 在后台 `Settings` 页面填写 Meta App ID / Secret 与 WhatsApp Access Token。
2. 添加 Meta 广告账户 `act_xxxx` 和 Access Token。
3. 配置 WhatsApp Phone Number ID 用于发送消息。

## 产品图床

如需 AI 自动附带产品图，建议挂载目录并配置 Nginx 静态访问：

```bash
mkdir -p /home/product_img
# docker-compose.yml 中挂载该目录
# 或在 Nginx 中配置：
# location /product_img { alias /home/product_img; }
```

## SSL

建议使用 Nginx + Let's Encrypt：

```nginx
server {
  listen 443 ssl;
  server_name your-domain.com;

  ssl_certificate /path/to/cert.pem;
  ssl_certificate_key /path/to/key.pem;

  location / {
    proxy_pass http://localhost:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection 'upgrade';
    proxy_set_header Host $host;
  }
}
```

## 健康检查

```bash
curl https://your-domain.com/health
```
