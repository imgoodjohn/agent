import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, Table, Button, Space, Tag, message, Tabs, Drawer, Descriptions } from 'antd'
import dayjs from 'dayjs'
import api from '../utils/api'

const triggerLabel: Record<string, string> = {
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

const statusLabelMap: Record<string, { label: string; color: string }> = {
  success: { label: '成功', color: 'green' },
  failed: { label: '失败', color: 'red' },
  waiting: { label: '等待中', color: 'blue' },
  pending: { label: '执行中', color: 'orange' },
}

interface ScheduledMessage {
  id: string
  content: string
  templateName?: string
  scheduledAt: string
  sent: boolean
  sentAt?: string
  customer?: { phoneNumber: string; name?: string }
  context?: any
}

interface WorkflowRule {
  id: string
  name: string
  trigger: string
}

interface FollowUpLog {
  id: string
  trigger: string
  sentAt: string
  customer?: { phoneNumber: string; name?: string }
}

interface WorkflowExecution {
  id: string
  ruleId?: string
  ruleName?: string
  trigger: string
  customerId: string
  status: 'pending' | 'success' | 'failed' | 'waiting'
  actions?: any[]
  error?: string
  context?: any
  startedAt: string
  completedAt?: string
}

export default function WorkflowExecutions() {
  const [loading, setLoading] = useState(false)
  const [scheduledMessages, setScheduledMessages] = useState<ScheduledMessage[]>([])
  const [followUpLogs, setFollowUpLogs] = useState<FollowUpLog[]>([])
  const [workflowExecutions, setWorkflowExecutions] = useState<WorkflowExecution[]>([])
  const [rules, setRules] = useState<WorkflowRule[]>([])
  const [selectedExecution, setSelectedExecution] = useState<WorkflowExecution | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const [execRes, rulesRes] = await Promise.all([
        api.get('/workflows/executions'),
        api.get('/workflows/rules'),
      ])
      setScheduledMessages(execRes.data.scheduledMessages)
      setFollowUpLogs(execRes.data.followUpLogs)
      setWorkflowExecutions(execRes.data.workflowExecutions || [])
      setRules(rulesRes.data.rules || [])
    } catch {
      message.error('加载执行记录失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const runScheduled = async () => {
    try {
      const res = await api.post('/workflows/run-scheduled')
      message.success(`已处理 ${res.data.sent} 条延时消息`)
      load()
    } catch {
      message.error('执行失败')
    }
  }

  const runFollowUps = async () => {
    try {
      const res = await api.post('/workflows/run-follow-ups')
      message.success(`跟进处理：发送 ${res.data.sent}，跳过 ${res.data.skipped}`)
      load()
    } catch {
      message.error('执行失败')
    }
  }

  const getRuleName = (record: ScheduledMessage | FollowUpLog) => {
    const ctx = (record as ScheduledMessage).context
    const ruleId = ctx?.ruleId
    if (ruleId) {
      const rule = rules.find((r) => r.id === ruleId)
      if (rule) return rule.name
    }
    const trigger = (record as FollowUpLog).trigger
    if (trigger) {
      const rule = rules.find((r) => r.trigger === trigger)
      if (rule) return rule.name
    }
    return '-'
  }

  const scheduledColumns = [
    {
      title: '客户',
      render: (_: any, record: ScheduledMessage) =>
        record.customer?.name || record.customer?.phoneNumber || '-',
    },
    { title: '内容 / 模板', dataIndex: 'content', ellipsis: true },
    {
      title: '模板名',
      dataIndex: 'templateName',
      render: (v?: string) => v || '-',
    },
    {
      title: '计划时间',
      dataIndex: 'scheduledAt',
      render: (v: string) => dayjs(v).format('MM-DD HH:mm'),
    },
    {
      title: '状态',
      dataIndex: 'sent',
      render: (v: boolean) =>
        v ? <Tag color="green">已发送</Tag> : <Tag color="orange">待发送</Tag>,
    },
    {
      title: '发送时间',
      dataIndex: 'sentAt',
      render: (v?: string) => (v ? dayjs(v).format('MM-DD HH:mm') : '-'),
    },
    {
      title: '规则',
      render: (_: any, record: ScheduledMessage) => getRuleName(record),
    },
  ]

  const followUpColumns = [
    {
      title: '客户',
      render: (_: any, record: FollowUpLog) =>
        record.customer?.name || record.customer?.phoneNumber || '-',
    },
    {
      title: '触发器',
      dataIndex: 'trigger',
      render: (v: string) => <Tag>{triggerLabel[v] || v}</Tag>,
    },
    {
      title: '发送时间',
      dataIndex: 'sentAt',
      render: (v: string) => dayjs(v).format('MM-DD HH:mm'),
    },
    {
      title: '规则',
      render: (_: any, record: FollowUpLog) => getRuleName(record),
    },
  ]

  const executionColumns = [
    {
      title: '规则',
      dataIndex: 'ruleName',
      render: (v?: string) => v || '-',
    },
    {
      title: '触发器',
      dataIndex: 'trigger',
      render: (v: string) => <Tag>{triggerLabel[v] || v}</Tag>,
    },
    {
      title: '客户 ID',
      dataIndex: 'customerId',
      ellipsis: true,
    },
    {
      title: '状态',
      dataIndex: 'status',
      render: (v: string) => {
        if (v === 'success') return <Tag color="green">成功</Tag>
        if (v === 'failed') return <Tag color="red">失败</Tag>
        if (v === 'waiting') return <Tag color="blue">等待中</Tag>
        return <Tag color="orange">执行中</Tag>
      },
    },
    {
      title: '开始时间',
      dataIndex: 'startedAt',
      render: (v: string) => dayjs(v).format('MM-DD HH:mm:ss'),
    },
    {
      title: '耗时',
      render: (_: any, record: WorkflowExecution) =>
        record.completedAt ? `${dayjs(record.completedAt).diff(dayjs(record.startedAt), 'second')}s` : '-',
    },
    {
      title: '结果',
      render: (_: any, record: WorkflowExecution) => {
        if (record.status === 'failed') return <span style={{ color: 'red' }}>{record.error || '失败'}</span>
        if (record.actions && record.actions.length > 0) {
          return (
            <Space wrap>
              {record.actions.slice(0, 3).map((a: any, i: number) => (
                <Tag key={i} color={a.success ? 'green' : 'red'}>{actionLabelMap[a.type] || a.type || '跳过'}</Tag>
              ))}
              {record.actions.length > 3 ? <Tag>...</Tag> : null}
            </Space>
          )
        }
        return '-'
      },
    },
    {
      title: '详情',
      render: (_: any, record: WorkflowExecution) => (
        <Button size="small" onClick={() => setSelectedExecution(record)}>查看</Button>
      ),
    },
  ]

  return (
    <Card
      title="工作流执行结果"
      extra={
        <Space>
          <Button onClick={runScheduled}>执行延时消息</Button>
          <Button onClick={runFollowUps}>执行跟进规则</Button>
          <Button onClick={load}>刷新</Button>
        </Space>
      }
      loading={loading}
    >
      <Tabs
        defaultActiveKey="executions"
        items={[
          {
            key: 'executions',
            label: '执行日志',
            children: (
              <Table
                dataSource={workflowExecutions}
                rowKey="id"
                columns={executionColumns}
                pagination={{ pageSize: 10 }}
              />
            ),
          },
          {
            key: 'scheduled',
            label: '延时消息',
            children: (
              <Table
                dataSource={scheduledMessages}
                rowKey="id"
                columns={scheduledColumns}
                pagination={{ pageSize: 10 }}
              />
            ),
          },
          {
            key: 'followUps',
            label: '跟进日志',
            children: (
              <Table
                dataSource={followUpLogs}
                rowKey="id"
                columns={followUpColumns}
                pagination={{ pageSize: 10 }}
              />
            ),
          },
        ]}
      />
      <ExecutionDrawer
        execution={selectedExecution}
        onClose={() => setSelectedExecution(null)}
      />
    </Card>
  )
}

function formatContextValue(value: any): string {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function renderActionSummary(action: any): string {
  const label = actionLabelMap[action.type] || action.type
  switch (action.type) {
    case 'send_message':
      return action.result?.message || action.payload?.message || action.payload?.templateName || label
    case 'add_tag':
      return `${label}: ${action.result?.tag || action.payload?.tag || ''}`
    case 'remove_tag':
      return `${label}: ${action.result?.removed || action.payload?.tag || ''}`
    case 'set_customer_field':
      return `${label}: ${action.payload?.field || ''} = ${action.result?.value || action.payload?.value || ''}`
    case 'request_takeover':
      return `${label}${action.payload?.reason ? ' · ' + action.payload.reason : ''}`
    case 'assign_to_user':
      return `${label}: ${action.result?.assignedTo || action.payload?.userId || '广播'}`
    case 'update_status':
    case 'close_conversation':
      return `${label}: ${action.result?.status || action.payload?.status || ''}`
    case 'set_priority':
      return `${label}: ${action.result?.priority ?? action.payload?.priority ?? ''}`
    case 'notify_webhook':
      return `${label}: ${action.payload?.url || ''} (HTTP ${action.result?.status || ''})`
    case 'wait':
      return `${label}: ${action.payload?.minutes || 0} 分钟`
    case 'parallel':
      return `${label} (${(action.payload?.branches || action.result?.branches || []).length} 分支)`
    default:
      return label
  }
}

function ExecutionDrawer({ execution, onClose }: { execution: WorkflowExecution | null; onClose: () => void }) {
  const navigate = useNavigate()
  const statusInfo = execution ? statusLabelMap[execution.status] : undefined
  return (
    <Drawer title="执行详情" width={640} open={!!execution} onClose={onClose}>
      {execution && (
        <Space direction="vertical" style={{ width: '100%' }}>
          <Descriptions title="基本信息" bordered column={1} size="small">
            <Descriptions.Item label="规则">{execution.ruleName || '-'}</Descriptions.Item>
            <Descriptions.Item label="触发器">{triggerLabel[execution.trigger] || execution.trigger}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <Tag color={statusInfo?.color || 'default'}>{statusInfo?.label || execution.status}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="客户 ID">
              <Button type="link" style={{ padding: 0, height: 'auto' }} onClick={() => navigate(`/customers?customerId=${execution.customerId}`)}>{execution.customerId}</Button>
            </Descriptions.Item>
            {execution.context?.conversationId && (
              <Descriptions.Item label="会话 ID">
                <Button type="link" style={{ padding: 0, height: 'auto' }} onClick={() => navigate(`/inbox?conversationId=${execution.context.conversationId}`)}>{execution.context.conversationId}</Button>
              </Descriptions.Item>
            )}
            <Descriptions.Item label="开始时间">{dayjs(execution.startedAt).format('YYYY-MM-DD HH:mm:ss')}</Descriptions.Item>
            <Descriptions.Item label="完成时间">{execution.completedAt ? dayjs(execution.completedAt).format('YYYY-MM-DD HH:mm:ss') : '-'}</Descriptions.Item>
          </Descriptions>

          {execution.error && (
            <div style={{ background: '#fff2f0', color: '#cf1322', padding: 12, borderRadius: 4 }}>{execution.error}</div>
          )}

          <Card size="small" title="上下文">
            {execution.context && Object.keys(execution.context).length > 0 ? (
              Object.entries(execution.context).map(([key, value]) => (
                <div key={key} style={{ marginBottom: 4 }}><b>{key}：</b>{formatContextValue(value)}</div>
              ))
            ) : (
              <div style={{ color: '#888' }}>无</div>
            )}
          </Card>

          <Card size="small" title="动作结果">
            <Space direction="vertical" style={{ width: '100%' }}>
              {(execution.actions || []).map((action: any, i: number) => (
                <Card
                  key={i}
                  size="small"
                  title={
                    <Space>
                      <Tag color={action.success ? 'green' : action.success === false ? 'red' : 'default'}>{actionLabelMap[action.type] || action.type}</Tag>
                      {action.success === false && <Tag color="red">失败</Tag>}
                    </Space>
                  }
                >
                  <div style={{ wordBreak: 'break-all' }}>{renderActionSummary(action)}</div>
                  {action.error && <div style={{ color: 'red', marginTop: 4 }}>错误：{action.error}</div>}
                </Card>
              ))}
              {(!execution.actions || execution.actions.length === 0) && (
                <div style={{ color: '#888' }}>无动作记录</div>
              )}
            </Space>
          </Card>
        </Space>
      )}
    </Drawer>
  )
}
