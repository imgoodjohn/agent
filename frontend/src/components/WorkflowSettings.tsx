import { useState, useEffect } from 'react'
import { Card, Table, Button, Form, Input, Select, InputNumber, Space, message, Tag, Switch, Modal } from 'antd'
import api from '../utils/api'

interface Customer {
  id: string
  phoneNumber: string
  name?: string
}

interface WorkflowRule {
  id: string
  name: string
  trigger: string
  delayMinutes: number
  action: string
  isActive: boolean
  payload?: any
}

export default function WorkflowSettings() {
  const [rules, setRules] = useState<WorkflowRule[]>([])
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [workflowEnabled, setWorkflowEnabled] = useState(true)
  const [workflowLoading, setWorkflowLoading] = useState(false)
  const [testRule, setTestRule] = useState<WorkflowRule | null>(null)
  const [testCustomerId, setTestCustomerId] = useState<string | undefined>(undefined)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [form] = Form.useForm()

  const load = async () => {
    setLoading(true)
    try {
      const [rulesRes, envRes, customersRes] = await Promise.all([
        api.get('/workflows/rules'),
        api.get('/settings/system-config'),
        api.get('/customers?limit=500'),
      ])
      setRules(rulesRes.data.rules)
      setWorkflowEnabled(envRes.data.env.WORKFLOW_ENABLED !== 'false')
      setCustomers(customersRes.data.customers || [])
    } catch (error) {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const parsePayload = (values: any) => {
    const payload = { ...values.payload }
    if (payload.templateParams && typeof payload.templateParams === 'string') {
      try {
        payload.templateParams = JSON.parse(payload.templateParams)
      } catch (e) {
        payload.templateParams = [payload.templateParams]
      }
    }
    return { ...values, payload }
  }

  const handleAdd = async (values: any) => {
    try {
      await api.post('/workflows/rules', parsePayload(values))
      message.success('规则已添加')
      form.resetFields()
      load()
    } catch (error) {
      message.error('添加失败')
    }
  }

  const handleUpdate = async (id: string, values: any) => {
    try {
      await api.put(`/workflows/rules/${id}`, values)
      message.success('规则已更新')
      setEditing(null)
      load()
    } catch (error) {
      message.error('更新失败')
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/workflows/rules/${id}`)
      message.success('已删除')
      load()
    } catch (error) {
      message.error('删除失败')
    }
  }

  const handleRun = async () => {
    try {
      const res = await api.post('/workflows/run-scheduled')
      message.success(`已处理 ${res.data.sent} 条延时消息`)
      load()
    } catch (error) {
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

  const triggerColor: Record<string, string> = {
    order_created: 'blue',
    order_status_changed: 'orange',
    conversation_closed: 'purple',
    no_interaction_12h: 'gold',
    window_expiring_24h: 'red',
    abandoned: 'magenta',
  }

  const actionColor: Record<string, string> = {
    add_tag: 'green',
    send_message: 'cyan',
  }

  return (
    <Card
      title="工作流自动化"
      extra={
        <Space>
          <span>启用工作流 <Switch checked={workflowEnabled} onChange={toggleWorkflow} loading={workflowLoading} size="small" /></span>
          <Button type="primary" onClick={handleRun}>执行延时消息</Button>
        </Space>
      }
      loading={loading}
    >
      <Form form={form} layout="inline" onFinish={handleAdd} style={{ marginBottom: 16 }}>
        <Form.Item name="name" rules={[{ required: true }]}>
          <Input placeholder="规则名称" />
        </Form.Item>
        <Form.Item name="trigger" initialValue="order_created" rules={[{ required: true }]}>
          <Select style={{ width: 180 }} options={[
            { value: 'order_created', label: '订单创建' },
            { value: 'order_status_changed', label: '订单状态变更' },
            { value: 'conversation_closed', label: '会话关闭' },
            { value: 'no_interaction_12h', label: '12小时未互动' },
            { value: 'window_expiring_24h', label: '24小时窗口即将关闭' },
            { value: 'abandoned', label: '会话流失' },
          ]} />
        </Form.Item>
        <Form.Item name="delayMinutes" initialValue={0} rules={[{ required: true }]}>
          <InputNumber placeholder="延迟分钟" style={{ width: 100 }} />
        </Form.Item>
        <Form.Item name="action" initialValue="add_tag" rules={[{ required: true }]}>
          <Select style={{ width: 120 }} options={[
            { value: 'add_tag', label: '添加标签' },
            { value: 'send_message', label: '发送消息' },
          ]} />
        </Form.Item>
        <Form.Item name={['payload', 'tag']}>
          <Input placeholder="标签值" />
        </Form.Item>
        <Form.Item name={['payload', 'message']}>
          <Input placeholder="消息内容" />
        </Form.Item>
        <Form.Item name={['payload', 'templateName']}>
          <Input placeholder="WhatsApp 模板名" />
        </Form.Item>
        <Form.Item name={['payload', 'templateParams']}>
          <Input placeholder='模板变量 JSON 数组，如 ["John", "123"]' />
        </Form.Item>
        <Form.Item>
          <Button type="primary" htmlType="submit">添加</Button>
        </Form.Item>
      </Form>

      <Table
        dataSource={rules}
        rowKey="id"
        pagination={{ pageSize: 10 }}
        expandable={{
          expandedRowRender: (record: WorkflowRule) => (
            <div style={{ paddingLeft: 24 }}>
              <Space>
                <Tag color="blue">触发器</Tag>
                <span>{record.trigger}</span>
              </Space>
              <div style={{ margin: '8px 0' }}>
                <Tag color="default">延迟 {record.delayMinutes} 分钟</Tag>
                <span style={{ margin: '0 8px' }}>→</span>
                <Tag color={actionColor[record.action] || 'default'}>{record.action}</Tag>
              </div>
              {record.payload && (
                <pre style={{ background: '#f5f5f5', padding: 8, borderRadius: 4 }}>
                  {JSON.stringify(record.payload, null, 2)}
                </pre>
              )}
            </div>
          ),
          rowExpandable: () => true,
        }}
        columns={[
          {
            title: '名称',
            dataIndex: 'name',
            render: (text: string, record: WorkflowRule) =>
              editing === record.id ? (
                <Form onFinish={(values) => handleUpdate(record.id, values)} initialValues={record} layout="inline">
                  <Form.Item name="name" rules={[{ required: true }]}>
                    <Input style={{ width: 140 }} />
                  </Form.Item>
                  <Button type="primary" htmlType="submit" size="small">保存</Button>
                  <Button size="small" onClick={() => setEditing(null)}>取消</Button>
                </Form>
              ) : (
                text
              ),
          },
          {
            title: '触发器',
            dataIndex: 'trigger',
            render: (v: string) => <Tag color={triggerColor[v] || 'default'}>{v}</Tag>,
          },
          { title: '延迟(分)', dataIndex: 'delayMinutes' },
          {
            title: '动作',
            dataIndex: 'action',
            render: (v: string) => <Tag color={actionColor[v] || 'default'}>{v}</Tag>,
          },
          {
            title: '启用',
            dataIndex: 'isActive',
            render: (v: boolean) => (v ? '是' : '否'),
          },
          {
            title: '操作',
            render: (_: any, record: WorkflowRule) => (
              <Space>
                <Button size="small" onClick={() => { setEditing(record.id); form.setFieldsValue(record); }}>编辑</Button>
                <Button size="small" onClick={() => setTestRule(record)}>测试</Button>
                <Button size="small" danger onClick={() => handleDelete(record.id)}>删除</Button>
              </Space>
            ),
          },
        ]}
      />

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
