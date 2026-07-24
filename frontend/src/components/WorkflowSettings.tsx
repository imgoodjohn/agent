import { useState, useEffect } from 'react'
import {
  Card,
  Table,
  Button,
  Form,
  Input,
  Select,
  InputNumber,
  Space,
  message,
  Tag,
  Switch,
  Modal,
  Row,
  Col,
  Divider,
  Popover,
  Radio,
} from 'antd'
import { DeleteOutlined, PlusOutlined, DragOutlined, InfoCircleOutlined } from '@ant-design/icons'
import api from '../utils/api'
import { BranchEditor } from './WorkflowActionFields'

interface Customer {
  id: string
  phoneNumber: string
  name?: string
}

interface WorkflowAction {
  type: string
  payload: Record<string, any>
}

interface WorkflowCondition {
  field?: string
  operator?: string
  value?: any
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

const triggerOptions = [
  { value: 'order_created', label: '订单创建' },
  { value: 'order_status_changed', label: '订单状态变更' },
  { value: 'conversation_closed', label: '会话关闭' },
  { value: 'message_received', label: '收到客户消息' },
  { value: 'customer_created', label: '客户创建' },
  { value: 'no_interaction_12h', label: '12小时未互动' },
  { value: 'window_expiring_24h', label: '24小时窗口即将关闭' },
  { value: 'abandoned', label: '会话流失' },
]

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

const triggerColor: Record<string, string> = {
  order_created: 'blue',
  order_status_changed: 'orange',
  conversation_closed: 'purple',
  message_received: 'cyan',
  customer_created: 'green',
  no_interaction_12h: 'gold',
  window_expiring_24h: 'red',
  abandoned: 'magenta',
}

const actionColor: Record<string, string> = {
  send_message: 'cyan',
  add_tag: 'green',
  remove_tag: 'red',
  set_customer_field: 'magenta',
  request_takeover: 'purple',
  assign_to_user: 'geekblue',
  set_priority: 'orange',
  close_conversation: 'volcano',
  update_status: 'gold',
  notify_webhook: 'blue',
  wait: 'gold',
  parallel: 'geekblue',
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

const conditionFields = [
  { value: 'customer.tags', label: '客户标签' },
  { value: 'customer.name', label: '客户姓名' },
  { value: 'customer.phoneNumber', label: '客户手机号' },
  { value: 'order.status', label: '订单状态' },
  { value: 'order.totalAmount', label: '订单金额' },
  { value: 'context.status', label: '当前状态' },
]

const conditionOperators = [
  { value: 'eq', label: '等于' },
  { value: 'ne', label: '不等于' },
  { value: 'contains', label: '包含' },
  { value: 'gt', label: '大于' },
  { value: 'lt', label: '小于' },
  { value: 'in', label: '在列表中' },
  { value: 'not_in', label: '不在列表中' },
  { value: 'has_tag', label: '拥有标签' },
  { value: 'not_has_tag', label: '没有标签' },
]

const variableHint = (
  <div style={{ maxWidth: 300 }}>
    <div style={{ marginBottom: 4, fontWeight: 500 }}>可用变量</div>
    <div style={{ fontSize: 12 }}>
      <div>{'{{customerName}} / {{customer.name}} — 客户姓名'}</div>
      <div>{'{{customerPhone}} / {{customer.phone}} — 客户手机号'}</div>
      <div>{'{{orderNumber}} / {{order.number}} — 订单号'}</div>
      <div>{'{{orderStatus}} / {{order.status}} — 订单状态'}</div>
      <div>{'{{consultedSku}} / {{order.consultedSku}} — 咨询 SKU'}</div>
      <div>{'{{context.<key>}} — 上下文任意字段'}</div>
    </div>
  </div>
)

const VariableHint = () => (
  <Popover content={variableHint} title="变量说明">
    <InfoCircleOutlined style={{ marginLeft: 6, color: '#1890ff', cursor: 'pointer' }} />
  </Popover>
)

function ConditionValueInput({ name, restField }: { name: number; restField: any }) {
  return (
    <Form.Item
      noStyle
      shouldUpdate={(prev, cur) => prev?.conditions?.[name]?.operator !== cur?.conditions?.[name]?.operator}
    >
      {({ getFieldValue }) => {
        const operator = getFieldValue(['conditions', name, 'operator'])
        const isList = operator === 'in' || operator === 'not_in' || operator === 'has_tag' || operator === 'not_has_tag'
        if (isList) {
          return (
            <Form.Item {...restField} name={[name, 'value']} noStyle>
              <Select
                mode="tags"
                tokenSeparators={[',', '，', ' ']}
                placeholder="输入后回车，支持多个"
                style={{ width: '100%' }}
              />
            </Form.Item>
          )
        }
        return (
          <Form.Item {...restField} name={[name, 'value']} noStyle>
            <Input placeholder="值" />
          </Form.Item>
        )
      }}
    </Form.Item>
  )
}

export default function WorkflowSettings() {
  const [rules, setRules] = useState<WorkflowRule[]>([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<WorkflowRule | null>(null)
  const [workflowEnabled, setWorkflowEnabled] = useState(true)
  const [workflowLoading, setWorkflowLoading] = useState(false)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [users, setUsers] = useState<{ id: string; email: string; name?: string }[]>([])
  const [testRule, setTestRule] = useState<WorkflowRule | null>(null)
  const [testCustomerId, setTestCustomerId] = useState<string | undefined>(undefined)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const [form] = Form.useForm()

  const load = async () => {
    setLoading(true)
    try {
      const [rulesRes, envRes, customersRes, usersRes] = await Promise.all([
        api.get('/workflows/rules'),
        api.get('/settings/system-config'),
        api.get('/customers?limit=500'),
        api.get('/users'),
      ])
      setRules(rulesRes.data.rules)
      setWorkflowEnabled(envRes.data.env.WORKFLOW_ENABLED !== 'false')
      setCustomers(customersRes.data.customers || [])
      setUsers(usersRes.data.users || [])
    } catch (error) {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const stringifyJsonFields = (payload: any): any => {
    if (!payload) return payload
    const next: any = { ...payload }
    if (Array.isArray(next.templateParams) || (typeof next.templateParams === 'object' && next.templateParams !== null)) {
      next.templateParams = JSON.stringify(next.templateParams)
    }
    return next
  }

  const normalizeRule = (values: any): any => {
    const actions: WorkflowAction[] = (values.actions || [])
      .filter((a: any) => a?.type)
      .map((a: any) => {
        const payload = { ...(a.payload || {}) }
        if (typeof payload.templateParams === 'string') {
          try { payload.templateParams = JSON.parse(payload.templateParams) } catch {}
        }
        if (typeof payload.branches === 'string') {
          try { payload.branches = JSON.parse(payload.branches) } catch {}
        }
        return { type: a.type, payload }
      })
    const conditionType = values.conditionType || 'all'
    const conditions = (values.conditions || [])
      .filter((c: any) => c?.field && c?.operator)
      .map((c: any) => ({ field: c.field, operator: c.operator, value: c.value }))
    return {
      ...values,
      actions,
      condition: conditions.length > 0 ? { [conditionType]: conditions } : undefined,
    }
  }

  const handleSubmit = async (values: any) => {
    try {
      const data = normalizeRule(values)
      if (editing) {
        await api.put(`/workflows/rules/${editing.id}`, data)
        message.success('规则已更新')
      } else {
        await api.post('/workflows/rules', data)
        message.success('规则已添加')
      }
      closeModal()
      load()
    } catch (error) {
      message.error('保存失败')
    }
  }

  const closeModal = () => {
    setModalOpen(false)
    setEditing(null)
    form.resetFields()
  }

  const openCreate = () => {
    form.resetFields()
    form.setFieldsValue({ trigger: 'message_received', delayMinutes: 0, isActive: true, conditionType: 'all' })
    setEditing(null)
    setModalOpen(true)
  }

  const openEdit = (record: WorkflowRule) => {
    setEditing(record)
    const conditionType = record.condition?.any ? 'any' : 'all'
    const actions = (record.actions || [{ type: record.action, payload: record.payload || {} }])
      .map((a: any) => ({ ...a, payload: stringifyJsonFields(a.payload) }))
    form.setFieldsValue({
      name: record.name,
      trigger: record.trigger,
      delayMinutes: record.delayMinutes,
      isActive: record.isActive,
      actions,
      conditionType,
      conditions: record.condition?.any || record.condition?.all || [],
    })
    setModalOpen(true)
  }

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/workflows/rules/${id}`)
      message.success('已删除')
      load()
    } catch {
      message.error('删除失败')
    }
  }

  const handleRun = async () => {
    try {
      const res = await api.post('/workflows/run-scheduled')
      message.success(`已处理 ${res.data.sent} 条延时消息`)
      load()
    } catch {
      message.error('执行失败')
    }
  }

  const handleTestRule = async () => {
    if (!testRule || !testCustomerId) return
    try {
      await api.post(`/workflows/rules/${testRule.id}/trigger`, { customerId: testCustomerId })
      message.success('规则已触发')
      setTestRule(null)
      setTestCustomerId(undefined)
    } catch {
      message.error('触发失败')
    }
  }

  const toggleWorkflow = async (checked: boolean) => {
    setWorkflowLoading(true)
    try {
      await api.put('/settings/system-config', { env: { WORKFLOW_ENABLED: String(checked) } })
      setWorkflowEnabled(checked)
      message.success(checked ? '工作流已启用' : '工作流已禁用')
    } catch {
      message.error('保存失败')
    } finally {
      setWorkflowLoading(false)
    }
  }

  const renderActions = (actions?: WorkflowAction[]) => {
    if (!actions || actions.length === 0) return '-'
    return (
      <Space wrap>
        {actions.map((a, i) => (
          <Tag key={i} color={actionColor[a.type] || 'default'}>{actionLabelMap[a.type] || a.type}</Tag>
        ))}
      </Space>
    )
  }

  const columns = [
    { title: '名称', dataIndex: 'name' },
    {
      title: '触发器',
      dataIndex: 'trigger',
      render: (v: string) => <Tag color={triggerColor[v] || 'default'}>{triggerOptions.find((o) => o.value === v)?.label || v}</Tag>,
    },
    { title: '延迟(分)', dataIndex: 'delayMinutes', render: (v: number) => `${v} 分` },
    { title: '动作', dataIndex: 'actions', render: (_: any, record: WorkflowRule) => renderActions(record.actions) },
    {
      title: '启用',
      dataIndex: 'isActive',
      render: (v: boolean) => (v ? <Tag color="green">启用</Tag> : <Tag>禁用</Tag>),
    },
    {
      title: '操作',
      render: (_: any, record: WorkflowRule) => (
        <Space>
          <Button size="small" onClick={() => openEdit(record)}>编辑</Button>
          <Button size="small" onClick={() => setTestRule(record)}>测试</Button>
          <Button size="small" danger onClick={() => handleDelete(record.id)}>删除</Button>
        </Space>
      ),
    },
  ]

  return (
    <Card
      title="工作流自动化"
      extra={
        <Space>
          <span>启用工作流 <Switch checked={workflowEnabled} onChange={toggleWorkflow} loading={workflowLoading} size="small" /></span>
          <Button onClick={handleRun}>执行延时消息</Button>
          <Button type="primary" onClick={openCreate}>新增规则</Button>
        </Space>
      }
      loading={loading}
    >
      <Table dataSource={rules} rowKey="id" columns={columns} pagination={{ pageSize: 10 }} />

      <Modal
        title={editing ? '编辑规则' : '新增规则'}
        open={modalOpen}
        onCancel={closeModal}
        onOk={() => form.submit()}
        width={720}
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Row gutter={16}>
            <Col span={16}>
              <Form.Item name="name" label="规则名称" rules={[{ required: true }]}>
                <Input placeholder="例如：VIP 客户自动分配" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="isActive" label="启用" valuePropName="checked" initialValue={true}>
                <Switch />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={16}>
              <Form.Item name="trigger" label="触发器" rules={[{ required: true }]} initialValue="message_received">
                <Select options={triggerOptions} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="delayMinutes" label="延迟执行（分钟）" initialValue={0} rules={[{ required: true }]}>
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
          </Row>

          <Divider orientation="left">执行条件</Divider>
          <Form.Item name="conditionType" label="条件关系" initialValue="all" rules={[{ required: true }]}>
            <Radio.Group
              options={[
                { value: 'all', label: '全部满足' },
                { value: 'any', label: '任一满足' },
              ]}
            />
          </Form.Item>
          <Form.List name="conditions">
            {(fields, { add, remove }) => (
              <>
                {fields.map(({ key, name, ...restField }) => (
                  <Row key={key} gutter={8} align="middle" style={{ marginBottom: 8 }}>
                    <Col span={9}>
                      <Form.Item {...restField} name={[name, 'field']} rules={[{ required: true }]} noStyle>
                        <Select placeholder="选择字段" options={conditionFields} />
                      </Form.Item>
                    </Col>
                    <Col span={6}>
                      <Form.Item {...restField} name={[name, 'operator']} rules={[{ required: true }]} noStyle>
                        <Select placeholder="操作符" options={conditionOperators} />
                      </Form.Item>
                    </Col>
                    <Col span={7}>
                      <ConditionValueInput name={name} restField={restField} />
                    </Col>
                    <Col span={2}>
                      <Button type="link" danger icon={<DeleteOutlined />} onClick={() => remove(name)} />
                    </Col>
                  </Row>
                ))}
                <Button type="dashed" onClick={() => add()} icon={<PlusOutlined />}>添加条件</Button>
              </>
            )}
          </Form.List>

          <Divider orientation="left">执行动作（可拖拽排序）</Divider>
          <Form.List name="actions" initialValue={[{ type: 'send_message', payload: {} }]}>
            {(fields, { add, remove, move }) => (
              <>
                {fields.map(({ key, name, ...restField }) => (
                  <Card
                    key={key}
                    size="small"
                    style={{ marginBottom: 12, borderColor: dragOverIndex === name ? '#1890ff' : undefined }}
                  >
                    <Row gutter={8} align="middle">
                      <Col span={2}>
                        <div
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', String(name))
                            e.dataTransfer.effectAllowed = 'move'
                          }}
                          onDragOver={(e) => {
                            e.preventDefault()
                            setDragOverIndex(name as number)
                          }}
                          onDragLeave={() => setDragOverIndex(null)}
                          onDrop={(e) => {
                            e.preventDefault()
                            const from = parseInt(e.dataTransfer.getData('text/plain'), 10)
                            const to = name as number
                            if (!Number.isNaN(from) && from !== to) {
                              move(from, to)
                            }
                            setDragOverIndex(null)
                          }}
                          style={{ cursor: 'move', color: '#999', padding: '4px 0' }}
                          title="拖拽排序"
                        >
                          <DragOutlined />
                        </div>
                      </Col>
                      <Col span={18}>
                        <Form.Item {...restField} name={[name, 'type']} label="动作类型" rules={[{ required: true }]} initialValue="send_message">
                          <Select options={actionOptions} onChange={() => form.setFieldValue(['actions', name, 'payload'], {})} />
                        </Form.Item>
                      </Col>
                      <Col span={4} style={{ textAlign: 'right' }}>
                        <Button type="link" danger icon={<DeleteOutlined />} onClick={() => remove(name)}>删除</Button>
                      </Col>
                    </Row>
                    <Form.Item noStyle shouldUpdate={(prev: any, cur: any) => prev?.actions?.[name]?.type !== cur?.actions?.[name]?.type}>
                      {({ getFieldValue }) => {
                        const type = getFieldValue(['actions', name, 'type'])
                        return <ActionPayloadForm actionName={name} type={type} users={users} />
                      }}
                    </Form.Item>
                  </Card>
                ))}
                <Button type="dashed" onClick={() => add({ type: 'send_message', payload: {} })} icon={<PlusOutlined />}>添加动作</Button>
              </>
            )}
          </Form.List>
        </Form>
      </Modal>

      <Modal
        title={`测试规则：${testRule?.name || ''}`}
        open={!!testRule}
        onCancel={() => { setTestRule(null); setTestCustomerId(undefined) }}
        onOk={handleTestRule}
        okButtonProps={{ disabled: !testCustomerId }}
      >
        <p>选择要执行规则的客户：</p>
        <Select
          showSearch
          style={{ width: '100%' }}
          placeholder="搜索客户手机号/姓名"
          optionFilterProp="children"
          value={testCustomerId}
          onChange={setTestCustomerId}
          options={customers.map((c) => ({
            value: c.id,
            label: `${c.name || '未知'} (${c.phoneNumber})`,
          }))}
        />
      </Modal>
    </Card>
  )
}

function ActionPayloadForm({ actionName, type, users }: { actionName: number; type: string; users: { id: string; email: string; name?: string }[] }) {

  if (type === 'send_message') {
    return (
      <>
        <Form.Item
          name={[actionName, 'payload', 'message']}
          label={<>消息内容 <VariableHint /></>}
          rules={[{ required: true }]}
        >
          <Input.TextArea rows={2} placeholder="支持 {{customerName}} 等变量" />
        </Form.Item>
        <Form.Item name={[actionName, 'payload', 'templateName']} label="WhatsApp 模板名（可选）">
          <Input placeholder="例如 hello_world" />
        </Form.Item>
        <Form.Item
          name={[actionName, 'payload', 'templateParams']}
          label={<>模板变量 JSON 数组（可选） <VariableHint /></>}
        >
          <Input placeholder='["{{customerName}}", "{{orderNumber}}"]' />
        </Form.Item>
      </>
    )
  }

  if (type === 'add_tag' || type === 'remove_tag') {
    return (
      <Form.Item name={[actionName, 'payload', 'tag']} label="标签" rules={[{ required: true }]}>
        <Input placeholder="标签 id，支持变量" />
      </Form.Item>
    )
  }

  if (type === 'set_customer_field') {
    return (
      <>
        <Form.Item name={[actionName, 'payload', 'field']} label="字段" rules={[{ required: true }]} initialValue="notes">
          <Select options={[
            { value: 'name', label: '姓名' },
            { value: 'email', label: '邮箱' },
            { value: 'notes', label: '客户备注' },
          ]} />
        </Form.Item>
        <Form.Item name={[actionName, 'payload', 'value']} label="值" rules={[{ required: true }]}>
          <Input.TextArea rows={2} placeholder="支持 {{customerName}} 等变量" />
        </Form.Item>
      </>
    )
  }

  if (type === 'wait') {
    return (
      <Form.Item name={[actionName, 'payload', 'minutes']} label="等待分钟数" rules={[{ required: true }]} initialValue={5}>
        <InputNumber min={0} style={{ width: '100%' }} />
      </Form.Item>
    )
  }

  if (type === 'parallel') {
    return (
      <Form.Item name={[actionName, 'payload', 'branches']} label="并行分支" rules={[{ required: true }]}>
        <BranchEditor users={users} />
      </Form.Item>
    )
  }

  if (type === 'request_takeover') {
    return (
      <Form.Item name={[actionName, 'payload', 'reason']} label="接管原因（可选）" initialValue="workflow_request">
        <Input placeholder="例如：vip_customer, high_value_order" />
      </Form.Item>
    )
  }

  if (type === 'assign_to_user') {
    return (
      <>
        <Form.Item name={[actionName, 'payload', 'userId']} label="目标客服" rules={[{ required: true }]}>
          <Select options={users.map((u) => ({ value: u.id, label: u.name || u.email }))} placeholder="选择客服" />
        </Form.Item>
        <Form.Item name={[actionName, 'payload', 'reason']} label="分配原因（可选）" initialValue="workflow_assign">
          <Input placeholder="例如：vip_customer" />
        </Form.Item>
      </>
    )
  }

  if (type === 'set_priority') {
    return (
      <Form.Item name={[actionName, 'payload', 'priority']} label="优先级" rules={[{ required: true }]} initialValue={1}>
        <InputNumber min={0} max={5} style={{ width: '100%' }} />
      </Form.Item>
    )
  }

  if (type === 'close_conversation') {
    return null
  }

  if (type === 'update_status') {
    return (
      <Form.Item name={[actionName, 'payload', 'status']} label="新状态" rules={[{ required: true }]} initialValue="processing">
        <Select options={[
          { value: 'unread', label: '未读' },
          { value: 'read', label: '已读' },
          { value: 'processing', label: '处理中' },
          { value: 'resolved', label: '已解决' },
        ]} />
      </Form.Item>
    )
  }

  if (type === 'notify_webhook') {
    return (
      <>
        <Form.Item name={[actionName, 'payload', 'url']} label="Webhook URL" rules={[{ required: true }]}>
          <Input placeholder="https://example.com/webhook" />
        </Form.Item>
        <Form.Item name={[actionName, 'payload', 'body']} label="附加 JSON 内容">
          <Input.TextArea rows={2} placeholder='{"key": "value"}' />
        </Form.Item>
      </>
    )
  }

  return null
}
