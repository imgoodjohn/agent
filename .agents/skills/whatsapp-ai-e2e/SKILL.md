---
name: WhatsApp AI E2E Manual Testing
description: How to manually test the WhatsApp AI customer-service app in Chrome and run the Playwright e2e suite for imgoodjohn/agent.
---

# WhatsApp AI E2E Manual Testing

## Preconditions

- PostgreSQL container `whatsapp-ai-db` must be running on `5432`.
- Backend dev server on `http://localhost:3000` and frontend on `http://localhost:3001`.
- `.env` must contain `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`.
- A system Chrome with remote debugging is available at `http://localhost:29229`.

## Seeded admin credentials

- Email: `e2e-admin@example.com`
- Password: `E2eAdmin123!`

## One-shot setup if needed

```bash
docker-compose up -d
npm install
npx playwright install chromium
cd frontend && npm install
cd ..
npx prisma generate
npm run db:push
```

## Start dev servers

```bash
# terminal 1
npm run dev
# terminal 2
cd frontend && npm run dev
```

## Manual Chrome smoke flow

1. Open/maximize Chrome and go to `http://localhost:3001/login`.
2. Login with the seeded admin. Expect redirect to `/inbox` and the sidebar to show:
   `收件箱, 客户管理, 商品管理, 订单管理, 知识库, 工作流, 用户管理, 系统设置`.
3. Click through each sidebar item and verify the URL and page content.
4. **Settings → AI 配置 → 业务回复**: verify model name and endpoint are populated.
5. **Settings → 集成配置**: verify the external order callback URL is visible and ends in `/api/orders/callback`.
6. **收件箱**: look for `E2E Customer` and the preview `Hello, I want to buy E2E Product`; click the conversation and confirm the chat panel opens.
7. **商品管理**: search `E2E Product`; expect one row with SKU `E2E-SKU-001` and price `¥99.99`.
8. **订单管理**: run `npm run demo:external-order`, note the generated `orderNumber`, then search it in the UI; expect status `已发货` (`shipped`).

## Automated smoke check

```bash
npm run test:e2e
```

This resets the DB via `e2e/global-setup.ts`, seeds the admin/product/customer/conversation, and runs the Playwright specs. All specs should pass.

## Devin secrets needed

- `OPENAI_API_KEY` — for AI config and any AI-driven flows.
