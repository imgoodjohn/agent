import { useState, useEffect } from 'react'
import { Card, Table, Button, Space, Tag, message, Tabs, Drawer } from 'antd'
import dayjs from 'dayjs'
import api from '../utils/api'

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
    assign_to_user: '请求人工接管',
    update_status: '更新会话状态',
    notify_webhook: 'Webhook 通知',
    wait: '等待',
    parallel: '并行分支',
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
      <Drawer
        title="执行详情"
        width={560}
        open={!!selectedExecution}
        onClose={() => setSelectedExecution(null)}
      >
        {selectedExecution && (
          <>
            <p><b>规则：</b>{selectedExecution.ruleName || '-'}</p>
            <p><b>触发器：</b>{triggerLabel[selectedExecution.trigger] || selectedExecution.trigger}</p>
            <p><b>状态：</b>{selectedExecution.status}</p>
            <p><b>客户 ID：</b>{selectedExecution.customerId}</p>
            <p><b>开始时间：</b>{dayjs(selectedExecution.startedAt).format('YYYY-MM-DD HH:mm:ss')}</p>
            <p><b>完成时间：</b>{selectedExecution.completedAt ? dayjs(selectedExecution.completedAt).format('YYYY-MM-DD HH:mm:ss') : '-'}</p>
            {selectedExecution.error && (
              <pre style={{ color: 'red', whiteSpace: 'pre-wrap' }}>{selectedExecution.error}</pre>
            )}
            <h4>上下文</h4>
            <pre style={{ whiteSpace: 'pre-wrap', background: '#f5f5f5', padding: 12 }}>{JSON.stringify(selectedExecution.context, null, 2)}</pre>
            <h4>动作结果</h4>
            <pre style={{ whiteSpace: 'pre-wrap', background: '#f5f5f5', padding: 12 }}>{JSON.stringify(selectedExecution.actions, null, 2)}</pre>
          </>
        )}
      </Drawer>
    </Card>
  )
}
