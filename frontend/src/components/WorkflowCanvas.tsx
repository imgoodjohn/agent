import { useEffect, useMemo, useState, useCallback } from 'react'
import { Card, Select, Button, Space, Drawer, Form, Input, Tag, message } from 'antd'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Node,
  Edge,
  useNodesState,
  useEdgesState,
  ReactFlowProvider,
  Panel,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import api from '../utils/api'

interface WorkflowCondition {
  all?: WorkflowCondition[]
  any?: WorkflowCondition[]
  field?: string
  operator?: string
  value?: any
}

interface WorkflowAction {
  type: string
  payload: Record<string, any>
}

interface WorkflowRule {
  id: string
  name: string
  trigger: string
  delayMinutes: number
  condition?: { all?: WorkflowCondition[]; any?: WorkflowCondition[] }
  actions?: WorkflowAction[]
  action?: string
  payload?: any
  isActive: boolean
}

const actionOptions = [
  { value: 'send_message', label: '发送消息' },
  { value: 'add_tag', label: '添加标签' },
  { value: 'remove_tag', label: '移除标签' },
  { value: 'set_customer_field', label: '设置客户字段' },
  { value: 'request_takeover', label: '请求人工接管' },
  { value: 'assign_to_user', label: '指定分配客服' },
  { value: 'set_priority', label: '设置优先级' },
  { value: 'close_conversation', label: '结束会话' },
  { value: 'update_status', label: '更新会话状态' },
  { value: 'notify_webhook', label: 'Webhook 通知' },
  { value: 'wait', label: '等待' },
  { value: 'parallel', label: '并行分支' },
]

const triggerLabelMap: Record<string, string> = {
  order_created: '订单创建',
  order_status_changed: '订单状态变更',
  conversation_closed: '会话关闭',
  message_received: '收到客户消息',
  customer_created: '客户创建',
  no_interaction_12h: '12小时未互动',
  window_expiring_24h: '24小时窗口即将关闭',
  abandoned: '会话流失',
}

const actionLabelMap: Record<string, string> = {
  send_message: '发送消息',
  add_tag: '添加标签',
  remove_tag: '移除标签',
  set_customer_field: '设置客户字段',
  request_takeover: '请求人工接管',
  assign_to_user: '指定分配客服',
  set_priority: '设置优先级',
  close_conversation: '结束会话',
  update_status: '更新会话状态',
  notify_webhook: 'Webhook 通知',
  wait: '等待',
  parallel: '并行分支',
}

const operatorLabelMap: Record<string, string> = {
  gt: '>', gte: '≥', lt: '<', lte: '≤', eq: '=', ne: '≠',
  contains: '包含', in: '在列表中', not_in: '不在列表中',
  has_tag: '拥有标签', not_has_tag: '没有标签',
}

const fieldLabelMap: Record<string, string> = {
  'customer.tags': '客户标签', 'customer.name': '客户姓名', 'customer.phoneNumber': '客户手机号',
  'order.status': '订单状态', 'order.totalAmount': '订单金额', 'context.status': '当前状态',
}

function formatCondition(condition?: WorkflowCondition): string {
  if (!condition) return '无条件'
  if (condition.all && condition.all.length > 0) return condition.all.map(formatCondition).join(' 且 ')
  if (condition.any && condition.any.length > 0) return condition.any.map(formatCondition).join(' 或 ')
  const field = fieldLabelMap[condition.field || ''] || condition.field || ''
  const op = operatorLabelMap[condition.operator || ''] || condition.operator || ''
  const value = Array.isArray(condition.value) ? condition.value.join(', ') : condition.value
  return `${field} ${op} ${value ?? ''}`
}

function summarizeAction(action: WorkflowAction): string {
  const label = actionLabelMap[action.type] || action.type
  if (action.type === 'send_message') return action.payload?.message || action.payload?.templateName || label
  if (['add_tag', 'remove_tag'].includes(action.type)) return `${label}: ${action.payload?.tag || ''}`
  if (action.type === 'set_customer_field') return `${label}: ${action.payload?.field || ''} = ${action.payload?.value || ''}`
  if (action.type === 'wait') return `${label}: ${action.payload?.minutes || 0} 分钟`
  if (action.type === 'parallel') return `${label} (${(action.payload?.branches || []).length} 分支)`
  if (action.type === 'update_status') return `${label}: ${action.payload?.status || ''}`
  if (action.type === 'close_conversation') return label
  if (action.type === 'set_priority') return `${label}: ${action.payload?.priority ?? ''}`
  if (action.type === 'notify_webhook') return `${label}: ${action.payload?.url || ''}`
  if (['request_takeover', 'assign_to_user'].includes(action.type)) {
    if (action.type === 'assign_to_user' && action.payload?.userId) return `${label}: ${action.payload.userId}`
    return action.payload?.reason ? `原因：${action.payload.reason}` : ''
  }
  return label
}

function buildFlow(rule: WorkflowRule | undefined): { nodes: Node[]; edges: Edge[] } {
  if (!rule) return { nodes: [], edges: [] }

  const nodes: Node[] = []
  const edges: Edge[] = []
  let y = 0

  nodes.push({
    id: 'trigger',
    type: 'default',
    position: { x: 200, y },
    data: { label: <div><Tag color="blue">触发器</Tag><div>{triggerLabelMap[rule.trigger] || rule.trigger}</div></div> },
    style: { width: 180, textAlign: 'center' },
  })

  y += 120
  const conditionText = formatCondition(rule.condition)
  nodes.push({
    id: 'condition',
    type: 'default',
    position: { x: 180, y },
    data: { label: <div><Tag color="orange">执行条件</Tag><div style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{conditionText}</div></div> },
    style: { width: 220, textAlign: 'center' },
  })
  edges.push({ id: 'e-trigger-condition', source: 'trigger', target: 'condition' })

  const actions = rule.actions && rule.actions.length > 0
    ? rule.actions
    : rule.action
      ? [{ type: rule.action, payload: rule.payload || {} }]
      : []

  let prev = 'condition'
  actions.forEach((action, i) => {
    y += 140
    const summary = summarizeAction(action)
    nodes.push({
      id: `action-${i}`,
      type: 'default',
      position: { x: 200, y },
      data: {
        actionIndex: i,
        label: (
          <div>
            <Tag color="green">动作 {i + 1}</Tag>
            <div>{actionLabelMap[action.type] || action.type}</div>
            <div style={{ fontSize: 11, color: '#888' }}>{summary}</div>
          </div>
        ),
      },
      style: { width: 180, textAlign: 'center', cursor: 'pointer' },
    })
    edges.push({ id: `e-${prev}-${i}`, source: prev, target: `action-${i}` })
    prev = `action-${i}`
  })

  return { nodes, edges }
}

function defaultPayload(type: string): Record<string, any> {
  switch (type) {
    case 'send_message': return { message: '' }
    case 'add_tag':
    case 'remove_tag': return { tag: '' }
    case 'set_customer_field': return { field: 'notes', value: '' }
    case 'wait': return { minutes: 5 }
    case 'parallel': return { branches: [] }
    case 'update_status': return { status: 'processing' }
    case 'close_conversation': return {}
    case 'set_priority': return { priority: 1 }
    case 'assign_to_user': return { userId: '', reason: 'workflow_assign' }
    case 'notify_webhook': return { url: '' }
    case 'request_takeover': return { reason: 'workflow_request' }
    default: return {}
  }
}

function Canvas({ selected }: { selected?: WorkflowRule }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [rule, setRule] = useState<WorkflowRule | undefined>(selected)

  useEffect(() => {
    setRule(selected)
    const { nodes, edges } = buildFlow(selected)
    setNodes(nodes)
    setEdges(edges)
  }, [selected])

  useEffect(() => {
    if (!rule) return
    const { nodes, edges } = buildFlow(rule)
    setNodes(nodes)
    setEdges(edges)
  }, [rule])

  const onNodeClick = useCallback((_: any, node: Node) => {
    const idx = node.data?.actionIndex
    if (typeof idx === 'number') {
      setSelectedIndex(idx)
      setDrawerOpen(true)
    }
  }, [])

  const onDragOver = useCallback((event: any) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }, [])

  const onDrop = useCallback((event: any) => {
    event.preventDefault()
    const type = event.dataTransfer.getData('application/workflow-node')
    if (!type || !rule) return
    const actions = [...(rule.actions || [])]
    actions.push({ type, payload: defaultPayload(type) })
    const next = { ...rule, actions }
    setRule(next)
    setDirty(true)
  }, [rule])

  const addAction = (type: string) => {
    if (!rule) return
    const actions = [...(rule.actions || [])]
    actions.push({ type, payload: defaultPayload(type) })
    setRule({ ...rule, actions })
    setDirty(true)
  }

  const deleteAction = (index: number) => {
    if (!rule) return
    const actions = (rule.actions || []).filter((_, i) => i !== index)
    setRule({ ...rule, actions })
    setDrawerOpen(false)
    setDirty(true)
  }

  const updateAction = (index: number, newAction: WorkflowAction) => {
    if (!rule) return
    const actions = [...(rule.actions || [])]
    actions[index] = newAction
    setRule({ ...rule, actions })
    setDirty(true)
  }

  const saveRule = async () => {
    if (!rule) return
    try {
      const data = {
        actions: rule.actions,
        condition: rule.condition,
        delayMinutes: rule.delayMinutes,
        isActive: rule.isActive,
      }
      await api.put(`/workflows/rules/${rule.id}`, data)
      message.success('规则已保存')
      setDirty(false)
    } catch {
      message.error('保存失败')
    }
  }

  const selectedAction = selectedIndex !== null ? rule?.actions?.[selectedIndex] : undefined

  return (
    <div style={{ display: 'flex', height: 480 }}>
      <div style={{ width: 160, borderRight: '1px solid #eee', padding: '12px 8px', overflowY: 'auto', background: '#fafafa' }}>
        <div style={{ fontWeight: 500, marginBottom: 8 }}>组件库</div>
        <Space direction="vertical" style={{ width: '100%' }}>
          {actionOptions.map((opt) => (
            <div
              key={opt.value}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/workflow-node', opt.value)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onClick={() => addAction(opt.value)}
              style={{
                padding: '6px 8px',
                border: '1px dashed #1890ff',
                borderRadius: 4,
                cursor: 'grab',
                background: '#fff',
                fontSize: 13,
              }}
            >
              {opt.label}
            </div>
          ))}
        </Space>
      </div>
      <div style={{ flex: 1 }} onDragOver={onDragOver} onDrop={onDrop}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={onNodeClick}
          fitView
          attributionPosition="bottom-left"
        >
          <Background />
          <Controls />
          <MiniMap />
          <Panel position="top-right">
            <Button type="primary" disabled={!dirty} onClick={saveRule}>{dirty ? '保存画布' : '已同步'}</Button>
          </Panel>
        </ReactFlow>
      </div>
      <ActionDrawer
        open={drawerOpen && !!selectedAction}
        action={selectedAction}
        onClose={() => setDrawerOpen(false)}
        onChange={(a) => selectedIndex !== null && updateAction(selectedIndex, a)}
        onDelete={() => selectedIndex !== null && deleteAction(selectedIndex)}
      />
    </div>
  )
}

function ActionDrawer({ open, action, onClose, onChange, onDelete }: {
  open: boolean
  action?: WorkflowAction
  onClose: () => void
  onChange: (a: WorkflowAction) => void
  onDelete: () => void
}) {
  const [form] = Form.useForm()

  useEffect(() => {
    if (action) form.setFieldsValue({ type: action.type, payload: JSON.stringify(action.payload || {}, null, 2) })
  }, [action, form])

  const handleFinish = (values: any) => {
    try {
      const payload = typeof values.payload === 'string' ? JSON.parse(values.payload) : values.payload
      onChange({ type: values.type, payload })
      onClose()
    } catch {
      message.error('Payload JSON 格式错误')
    }
  }

  const type = Form.useWatch('type', form)

  return (
    <Drawer title="编辑动作" width={480} open={open} onClose={onClose}>
      {action && (
        <Form form={form} layout="vertical" onFinish={handleFinish}>
          <Form.Item name="type" label="动作类型" rules={[{ required: true }]}>
            <Select options={actionOptions} />
          </Form.Item>
          <Form.Item name="payload" label="Payload (JSON)" rules={[{ required: true }]}>
            <Input.TextArea rows={10} placeholder={`{\n  "message": "您好"\n}`} />
          </Form.Item>
          <div style={{ color: '#888', fontSize: 12, marginBottom: 12 }}>
            {type === 'send_message' && '字段：message, templateName, templateParams'}
            {type === 'add_tag' && '字段：tag'}
            {type === 'remove_tag' && '字段：tag'}
            {type === 'set_customer_field' && '字段：field(name|email|notes), value'}
            {type === 'wait' && '字段：minutes'}
            {type === 'parallel' && '字段：branches (二维动作数组)'}
            {type === 'update_status' && '字段：status'}
            {type === 'close_conversation' && '无需字段'}
            {type === 'set_priority' && '字段：priority (0-5)'}
            {type === 'assign_to_user' && '字段：userId, reason'}
            {type === 'request_takeover' && '字段：reason'}
            {type === 'notify_webhook' && '字段：url, body'}
          </div>
          <Space>
            <Button type="primary" htmlType="submit">保存</Button>
            <Button danger onClick={onDelete}>删除</Button>
          </Space>
        </Form>
      )}
    </Drawer>
  )
}

export default function WorkflowCanvas() {
  const [rules, setRules] = useState<WorkflowRule[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/workflows/rules')
      const list = res.data.rules || []
      setRules(list)
      if (list.length > 0 && !selectedId) setSelectedId(list[0].id)
    } catch {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const selectedRule = useMemo(() => rules.find((r) => r.id === selectedId), [rules, selectedId])

  return (
    <Card
      title="流程画布"
      loading={loading}
      extra={
        <Select
          style={{ width: 240 }}
          value={selectedId}
          onChange={setSelectedId}
          options={rules.map((r) => ({ value: r.id, label: r.name }))}
          placeholder="选择工作流规则"
        />
      }
    >
      <ReactFlowProvider>
        <Canvas selected={selectedRule} />
      </ReactFlowProvider>
    </Card>
  )
}
