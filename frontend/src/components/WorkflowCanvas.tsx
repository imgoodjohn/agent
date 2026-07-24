import { useEffect, useMemo, useState } from 'react'
import { Card, Select, Tag } from 'antd'
import { ReactFlow, Background, Controls, MiniMap, Node, Edge } from '@xyflow/react'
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
  condition?: WorkflowCondition
  actions?: WorkflowAction[]
  action?: string
  payload?: any
  isActive: boolean
}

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
  request_takeover: '请求人工接管',
  assign_to_user: '请求人工接管',
  update_status: '更新会话状态',
  notify_webhook: 'Webhook 通知',
}

const operatorLabelMap: Record<string, string> = {
  eq: '等于',
  ne: '不等于',
  contains: '包含',
  gt: '大于',
  lt: '小于',
  in: '在列表中',
  not_in: '不在列表中',
  has_tag: '拥有标签',
  not_has_tag: '没有标签',
}

const fieldLabelMap: Record<string, string> = {
  'customer.tags': '客户标签',
  'customer.name': '客户姓名',
  'customer.phoneNumber': '客户手机号',
  'order.status': '订单状态',
  'order.totalAmount': '订单金额',
  'context.status': '当前状态',
}

function normalizeActions(rule: WorkflowRule): WorkflowAction[] {
  if (rule.actions && rule.actions.length > 0) return rule.actions
  if (rule.action) return [{ type: rule.action, payload: rule.payload || {} }]
  return []
}

function formatCondition(condition?: WorkflowCondition): string {
  if (!condition) return '无条件'
  if (condition.all && condition.all.length > 0) {
    return condition.all.map(formatCondition).join(' 且 ')
  }
  if (condition.any && condition.any.length > 0) {
    return condition.any.map(formatCondition).join(' 或 ')
  }
  const field = fieldLabelMap[condition.field || ''] || condition.field || ''
  const op = operatorLabelMap[condition.operator || ''] || condition.operator || ''
  const value = Array.isArray(condition.value) ? condition.value.join(', ') : condition.value
  return `${field} ${op} ${value ?? ''}`
}

function buildNodes(rule: WorkflowRule | undefined): { nodes: Node[]; edges: Edge[] } {
  if (!rule) return { nodes: [], edges: [] }

  const nodes: Node[] = []
  const edges: Edge[] = []
  const col = 200
  let y = 0

  nodes.push({
    id: 'trigger',
    type: 'default',
    position: { x: col, y },
    data: { label: <div><Tag color="blue">触发器</Tag><div>{triggerLabelMap[rule.trigger] || rule.trigger}</div></div> },
    style: { width: 180, textAlign: 'center' },
  })

  const actions = normalizeActions(rule)
  const conditionText = formatCondition(rule.condition)

  y += 90
  nodes.push({
    id: 'condition',
    type: 'default',
    position: { x: col, y },
    data: { label: <div><Tag color="orange">执行条件</Tag><div style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{conditionText}</div></div> },
    style: { width: 220, textAlign: 'center' },
  })
  edges.push({ id: 'e-trigger-condition', source: 'trigger', target: 'condition' })

  let prev = 'condition'
  actions.forEach((action, i) => {
    y += 110
    const label = actionLabelMap[action.type] || action.type
    const summary = action.type === 'send_message'
      ? action.payload?.message || action.payload?.templateName || ''
      : action.type === 'add_tag'
        ? action.payload?.tag || ''
        : action.type === 'update_status'
          ? action.payload?.status || ''
          : ''
    nodes.push({
      id: `action-${i}`,
      type: 'default',
      position: { x: col, y },
      data: { label: <div><Tag color="green">动作 {i + 1}</Tag><div>{label}</div><div style={{ fontSize: 11, color: '#888' }}>{summary}</div></div> },
      style: { width: 180, textAlign: 'center' },
    })
    edges.push({ id: `e-${prev}-${i}`, source: prev, target: `action-${i}` })
    prev = `action-${i}`
  })

  return { nodes, edges }
}

export default function WorkflowCanvas() {
  const [rules, setRules] = useState<WorkflowRule[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setLoading(true)
    api.get('/workflows/rules')
      .then((res) => {
        const list = res.data.rules || []
        setRules(list)
        if (list.length > 0 && !selectedId) setSelectedId(list[0].id)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const selectedRule = useMemo(() => rules.find((r) => r.id === selectedId), [rules, selectedId])
  const { nodes, edges } = useMemo(() => buildNodes(selectedRule), [selectedRule])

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
      <div style={{ height: 480 }}>
        <ReactFlow nodes={nodes} edges={edges} fitView attributionPosition="bottom-left">
          <Background />
          <Controls />
          <MiniMap />
        </ReactFlow>
      </div>
    </Card>
  )
}
