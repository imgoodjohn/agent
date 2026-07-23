# RequirementsAI — MCP 系统完整规范

本文档面向接入 MCP 的 AI Execution Agent（如 Claude Code）。说明如何通过 MCP 协议连接此平台、获取任务、提交结果。

---

## 一、连接方式

### 服务器端点

```
POST https://<your-domain>/api/mcp
Authorization: Bearer <mcp_api_key>
Content-Type: application/json
```

MCP API Key 在 Admin → Settings → MCP API Key 中获取。

### Transport：Streamable HTTP（直连，无需代理）

服务器实现 **MCP Streamable HTTP transport（2025-03-26 规范）**，支持 JSON 和 SSE 两种响应格式。Claude Desktop 可直接连接，无需 `mcp-proxy.mjs`。

**Claude Desktop 配置**（`claude_desktop_config.json`）：

```json
{
  "mcpServers": {
    "requirements-ai": {
      "type": "http",
      "url": "https://gt.omnirep.xyz/api/mcp",
      "headers": {
        "Authorization": "Bearer <从 Admin Settings 获取的 Key>"
      }
    }
  }
}
```

**Claude Code CLI 接入**（`claude mcp add`）：

```bash
claude mcp add --transport http requirements-ai \
  https://gt.omnirep.xyz/api/mcp \
  --header "Authorization: Bearer <your-key>"
```

> 备用方案（旧版客户端）：项目根目录的 `mcp-proxy.mjs` 仍可用于不支持 Streamable HTTP 的客户端。

---

## 二、标准工作流

```
1. get_project_spec(plan_id)          → 读取项目完整规范和技术标准（首先调用）
2. get_next_task(project_name)        → 获取最高优先级待执行任务
3. get_item_spec(item_id)             → 获取任务详细规范 + 验收标准
4. [本地实现任务]
5. report_test_results(item_id, ...)  → 提交测试结果（必须，有测试才能继续）
6. mark_item_complete(item_id)        → 标记完成（测试全通过后）
7. request_human_review(item_id, ...) → 请求人工审核（可选，重要任务）
8. 回到步骤 2，取下一个任务
```

---

## 三、所有 MCP Tools

### `search_plans`
查找方案（当不知道 plan_id 时使用）。

```json
{
  "query": "项目名称或关键词"
}
```

返回：匹配的方案列表（id, title, version, created_at）

---

### `get_plan`
获取方案概览（节省 context）。返回方案信息和所有 item 的 id/title/status 列表。

```json
{
  "plan_id": "uuid"
}
```

返回：方案标题、状态、版本、item 列表（Use `get_item_spec` with the ID for details）

---

### `get_item_spec`
获取单个任务的详细规范、验收标准、备注、待处理评论。

```json
{
  "item_id": "uuid"
}
```

返回：任务标题、描述、验收标准列表、测试结果、Notes、待处理评论（CRITICAL PENDING COMMENTS）

---

### `get_project_spec`
获取项目完整技术规范（项目专属 + 19 条固定规范 + 管理员补充）。  
**Execution Agent 启动时第一个调用。**

```json
{
  "plan_id": "uuid"
}
```

返回：完整 Markdown 格式规范文档

---

### `get_next_task`
获取下一个最高优先级待执行任务。可传 plan_id 或 project_name（内部自动搜索）。

```json
{
  "plan_id": "uuid",
  "project_name": "项目名称（二选一）"
}
```

返回：`{ id, title, description, plan_id, order_index }` 或 `{ done: true, message: "All tasks completed!" }`

---

### `get_workflow_status`
获取整体进度统计。

```json
{
  "plan_id": "uuid"
}
```

返回：`{ plan_id, total, stats: { pending: N, completed: N, ... }, progress_pct: 75 }`

---

### `report_test_results`
提交文件级测试结果。**每个任务完成后必须调用**，系统自动校验覆盖率。

```json
{
  "item_id": "uuid",
  "test_files": [
    {
      "file": "tests/auth.test.ts",
      "passed": 12,
      "failed": 0,
      "coverage_pct": 87.5
    }
  ],
  "output": "完整测试输出文本",
  "notes": "可选备注"
}
```

返回：
- 有失败：`❌ N tests failing. Fix them before marking complete.`
- 覆盖率不足：`⚠️ Coverage X% is below 80% minimum.`
- 全通过：`✅ All N tests passed. Item marked ready_to_complete.`

---

### `mark_item_complete`
标记任务已完成。只有在 `report_test_results` 返回全通过后才能调用。

```json
{
  "item_id": "uuid",
  "notes": "可选完成备注"
}
```

---

### `request_human_review`
将任务标记为"待人工审核"，并在关联 session 中发送通知。

```json
{
  "item_id": "uuid",
  "summary": "实现了什么、关键决策、注意事项"
}
```

---

### `add_note`
为任务添加实现备注。

```json
{
  "item_id": "uuid",
  "content": "备注内容"
}
```

---

### `get_rules`
批量获取规范规则详情。

```json
{
  "rule_ids": "R1,R2,R3"
}
```

返回：每条规则的描述、关键点、正确/错误代码示例、测试用例、常见错误

---

### `get_acceptance_criteria`
获取任务验收标准列表。

```json
{
  "item_id": "uuid"
}
```

---

### `get_code_example`
获取特定功能的代码示例。

```json
{
  "feature": "password_hashing",
  "language": "javascript"
}
```

---

### `get_test_template`
获取单元测试模板。

```json
{
  "feature": "user_auth",
  "language": "javascript"
}
```

---

### `get_context_checkpoint`
随机抽取 3 个规范问题，验证 Agent 对规范的理解。

```json
{}
```

---

### `get_mcp_workflow`
获取标准工作流说明（中文版）。

```json
{}
```

---

## 四、轮询接口

用于 Execution Agent 检测是否有新任务。

```
GET /api/mcp/workflow/{planId}/poll
Authorization: Bearer <mcp_api_key>
If-None-Match: <上次返回的 ETag>
```

- 有新任务：`200 { pending_count: N, has_work: true, next_task_id: "uuid" }`
- 无变化：`304 Not Modified`

---

## 五、强制规则

| 规则 | 说明 |
|------|------|
| **测试先行** | 每个任务必须有单元测试，覆盖率 ≥ 80%，才能标记完成 |
| **顺序执行** | 使用 `get_next_task` 按优先级逐个完成，不并发跳跃 |
| **规范对齐** | 启动时调用 `get_project_spec` 并严格遵守 19 条固定规范 |
| **先读 spec** | 调用 `get_item_spec` 后再动手，不猜测需求 |
| **禁止跳过测试** | 不能在没有 `report_test_results` 全通过的情况下调用 `mark_item_complete` |

---

## 六、错误格式

所有错误返回标准 JSON-RPC 格式：

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "error": {
    "code": -32001,
    "message": "Unauthorized"
  }
}
```

常见错误码：
- `-32001` — 未授权（API Key 错误）
- `-32603` — 内部错误
- `-32700` — JSON 解析错误
- `-32601` — 方法不存在
