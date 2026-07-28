import { Button, Card, Form, Input, InputNumber, Popover, Select, Space, Tag, message } from 'antd'
import { InfoCircleOutlined } from '@ant-design/icons'

export interface WorkflowAction {
  type: string
  payload: Record<string, any>
}

export const actionOptions = [
  { value: 'send_message', label: '发送消息' },
  { value: 'add_tag', label: '添加标签' },
  { value: 'remove_tag', label: '移除标签' },
  { value: 'set_customer_field', label: '设置客户字段' },
  { value: 'request_takeover', label: '请求人工接管' },
  { value: 'assign_to_user', label: '指定分配客服' },
  { value: 'set_priority', label: '设置优先级' },
  { value: 'update_status', label: '更新会话状态' },
  { value: 'notify_webhook', label: 'Webhook 通知' },
  { value: 'wait', label: '等待' },
  { value: 'parallel', label: '并行分支' },
]

export const branchActionOptions = actionOptions.filter((o) => o.value !== 'parallel')

export const actionLabelMap: Record<string, string> = {
  send_message: '发送消息',
  add_tag: '添加标签',
  remove_tag: '移除标签',
  set_customer_field: '设置客户字段',
  request_takeover: '请求人工接管',
  assign_to_user: '指定分配客服',
  set_priority: '设置优先级',
  update_status: '更新会话状态',
  notify_webhook: 'Webhook 通知',
  wait: '等待',
  parallel: '并行分支',
}

export function defaultPayload(type: string): Record<string, any> {
  switch (type) {
    case 'send_message': return { message: '' }
    case 'add_tag':
    case 'remove_tag': return { tag: '' }
    case 'set_customer_field': return { field: 'notes', value: '' }
    case 'wait': return { minutes: 5 }
    case 'parallel': return { branches: [] }
    case 'update_status': return { status: 'processing' }
    case 'set_priority': return { priority: 1 }
    case 'assign_to_user': return { userId: '', reason: 'workflow_assign' }
    case 'notify_webhook': return { url: '' }
    case 'request_takeover': return { reason: 'workflow_request' }
    default: return {}
  }
}

const VARIABLES = [
  { label: '客户姓名', value: '{{customer.name}}' },
  { label: '客户手机号', value: '{{customer.phone}}' },
  { label: '订单号', value: '{{order.number}}' },
  { label: '订单状态', value: '{{order.status}}' },
  { label: '咨询 SKU', value: '{{order.consultedSku}}' },
]

function copyText(text: string) {
  navigator.clipboard.writeText(text).then(() => {
    message.success({ content: `已复制 ${text}`, duration: 1.5 })
  }).catch(() => {
    message.error('复制失败，请手动复制')
  })
}

const variableHint = (
  <div style={{ maxWidth: 320 }}>
    <div style={{ marginBottom: 8, fontWeight: 500, fontSize: 13 }}>点击变量名即可复制</div>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {VARIABLES.map((v) => (
        <Tag
          key={v.value}
          color="blue"
          style={{ cursor: 'pointer', userSelect: 'none', marginBottom: 0 }}
          onClick={() => copyText(v.value)}
          title={v.label}
        >
          {v.value}
        </Tag>
      ))}
    </div>
    <div style={{ marginTop: 8, fontSize: 11, color: '#8c8c8c' }}>
      {'{{context.<key>}} — 上下文任意字段'}
    </div>
  </div>
)

export const VariableHint = () => (
  <Popover content={variableHint} title="可用变量" trigger="click">
    <InfoCircleOutlined style={{ marginLeft: 6, color: '#1890ff', cursor: 'pointer' }} />
  </Popover>
)

export function ActionPayloadFields({ action, users, allowedTypes = actionOptions, onChange }: {
  action: WorkflowAction
  users: { id: string; email: string; name?: string }[]
  allowedTypes?: { value: string; label: string }[]
  onChange: (a: WorkflowAction) => void
}) {
  const { type, payload } = action
  const setType = (type: string) => onChange({ type, payload: defaultPayload(type) })
  const setPayload = (patch: Record<string, any>) => onChange({ ...action, payload: { ...payload, ...patch } })

  return (
    <>
      <Form.Item label="动作类型" required>
        <Select value={type} onChange={setType} options={allowedTypes} />
      </Form.Item>

      {type === 'send_message' && (
        <>
          <Form.Item label={<>消息内容 <VariableHint /></>}>
            <Input.TextArea rows={2} value={payload.message || ''} onChange={(e) => setPayload({ message: e.target.value })} placeholder="支持 {{customerName}} 等变量" />
          </Form.Item>
          <Form.Item label="WhatsApp 模板名（可选）">
            <Input value={payload.templateName || ''} onChange={(e) => setPayload({ templateName: e.target.value })} placeholder="例如 hello_world" />
          </Form.Item>
          <Form.Item label={<>模板变量 JSON 数组（可选） <VariableHint /></>}>
            <Input value={Array.isArray(payload.templateParams) ? JSON.stringify(payload.templateParams) : payload.templateParams || ''} onChange={(e) => setPayload({ templateParams: e.target.value })} placeholder='["{{customerName}}", "{{orderNumber}}"]' />
          </Form.Item>
        </>
      )}

      {(type === 'add_tag' || type === 'remove_tag') && (
        <Form.Item label="标签">
          <Input value={payload.tag || ''} onChange={(e) => setPayload({ tag: e.target.value })} placeholder="标签 id，支持变量" />
        </Form.Item>
      )}

      {type === 'set_customer_field' && (
        <>
          <Form.Item label="字段">
            <Select value={payload.field || 'notes'} onChange={(v) => setPayload({ field: v })} options={[
              { value: 'name', label: '姓名' },
              { value: 'email', label: '邮箱' },
              { value: 'notes', label: '客户备注' },
            ]} />
          </Form.Item>
          <Form.Item label="值">
            <Input.TextArea rows={2} value={payload.value || ''} onChange={(e) => setPayload({ value: e.target.value })} placeholder="支持 {{customerName}} 等变量" />
          </Form.Item>
        </>
      )}

      {type === 'request_takeover' && (
        <Form.Item label="接管原因（可选）">
          <Input value={payload.reason || ''} onChange={(e) => setPayload({ reason: e.target.value })} placeholder="例如：vip_customer" />
        </Form.Item>
      )}

      {type === 'assign_to_user' && (
        <>
          <Form.Item label="目标客服">
            <Select value={payload.userId || ''} onChange={(v) => setPayload({ userId: v })} options={users.map((u) => ({ value: u.id, label: u.name || u.email }))} placeholder="选择客服" />
          </Form.Item>
          <Form.Item label="分配原因（可选）">
            <Input value={payload.reason || ''} onChange={(e) => setPayload({ reason: e.target.value })} placeholder="例如：vip_customer" />
          </Form.Item>
        </>
      )}

      {type === 'set_priority' && (
        <Form.Item label="优先级">
          <InputNumber min={0} max={5} style={{ width: '100%' }} value={payload.priority || 0} onChange={(v) => setPayload({ priority: v })} />
        </Form.Item>
      )}

      {type === 'update_status' && (
        <Form.Item label="新状态">
          <Select value={payload.status || 'processing'} onChange={(v) => setPayload({ status: v })} options={[
            { value: 'unread', label: '未读' },
            { value: 'read', label: '已读' },
            { value: 'processing', label: '处理中' },
          ]} />
        </Form.Item>
      )}

      {type === 'notify_webhook' && (
        <>
          <Form.Item label="Webhook URL">
            <Input value={payload.url || ''} onChange={(e) => setPayload({ url: e.target.value })} placeholder="https://example.com/webhook" />
          </Form.Item>
          <Form.Item label="附加 JSON 内容">
            <Input.TextArea rows={2} value={payload.body || ''} onChange={(e) => setPayload({ body: e.target.value })} placeholder='{"key": "value"}' />
          </Form.Item>
        </>
      )}

      {type === 'wait' && (
        <Form.Item label="等待分钟数">
          <InputNumber min={0} style={{ width: '100%' }} value={payload.minutes || 0} onChange={(v) => setPayload({ minutes: v })} />
        </Form.Item>
      )}

      {type === 'parallel' && (
        <Form.Item label="并行分支">
          <BranchEditor branches={payload.branches || []} users={users} onChange={(branches) => setPayload({ branches })} />
        </Form.Item>
      )}
    </>
  )
}

export function BranchEditor({ branches, value, users, onChange }: {
  branches?: WorkflowAction[][]
  value?: WorkflowAction[][]
  users: { id: string; email: string; name?: string }[]
  onChange?: (b: WorkflowAction[][]) => void
}) {
  const data = branches ?? value ?? []

  const updateBranch = (idx: number, branch: WorkflowAction[]) => {
    const next = [...data]
    next[idx] = branch
    onChange?.(next)
  }
  const addBranch = () => onChange?.([...data, []])
  const removeBranch = (idx: number) => {
    const next = [...data]
    next.splice(idx, 1)
    onChange?.(next)
  }

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      {data.map((branch, i) => (
        <Card key={i} size="small" title={`分支 ${i + 1}`} extra={<Button size="small" danger onClick={() => removeBranch(i)}>删除分支</Button>}>
          <Space direction="vertical" style={{ width: '100%' }}>
            {branch.map((subAction, j) => (
              <Card key={j} size="small" title={`动作 ${j + 1}`} extra={<Button size="small" danger onClick={() => updateBranch(i, branch.filter((_, k) => k !== j))}>删除动作</Button>}>
                <ActionPayloadFields
                  action={subAction}
                  users={users}
                  allowedTypes={branchActionOptions}
                  onChange={(a) => {
                    const next = [...branch]
                    next[j] = a
                    updateBranch(i, next)
                  }}
                />
              </Card>
            ))}
            <Button size="small" onClick={() => updateBranch(i, [...branch, { type: 'send_message', payload: {} }])}>添加动作</Button>
          </Space>
        </Card>
      ))}
      <Button size="small" onClick={addBranch}>添加分支</Button>
    </Space>
  )
}
