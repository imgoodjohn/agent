import { useState, useEffect } from 'react'
import { Card, Table, Button, Form, Input, Select, InputNumber, Space, message } from 'antd'
import api from '../utils/api'

interface WorkflowRule {
  id: string
  name: string
  trigger: string
  delayMinutes: number
  action: string
  isActive: boolean
}

export default function WorkflowSettings() {
  const [rules, setRules] = useState<WorkflowRule[]>([])
  const [loading, setLoading] = useState(false)
  const [form] = Form.useForm()

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/workflows/rules')
      setRules(res.data.rules)
    } catch (error) {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleAdd = async (values: any) => {
    try {
      await api.post('/workflows/rules', values)
      message.success('规则已添加')
      form.resetFields()
      load()
    } catch (error) {
      message.error('添加失败')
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
      message.success(`已发送 ${res.data.sent} 条延时消息`)
      load()
    } catch (error) {
      message.error('执行失败')
    }
  }

  return (
    <Card
      title="工作流自动化"
      extra={<Button type="primary" onClick={handleRun}>执行延时消息</Button>}
      loading={loading}
    >
      <Form form={form} layout="inline" onFinish={handleAdd}>
        <Form.Item name="name" rules={[{ required: true }]}>
          <Input placeholder="规则名称" />
        </Form.Item>
        <Form.Item name="trigger" initialValue="order_created" rules={[{ required: true }]}>
          <Select style={{ width: 160 }} options={[
            { value: 'order_created', label: '订单创建' },
            { value: 'order_status_changed', label: '订单状态变更' },
            { value: 'conversation_closed', label: '会话关闭' },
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
          <Input placeholder="标签值（add_tag）" />
        </Form.Item>
        <Form.Item name={['payload', 'message']}>
          <Input placeholder="消息内容（send_message）" />
        </Form.Item>
        <Form.Item>
          <Button type="primary" htmlType="submit">添加</Button>
        </Form.Item>
      </Form>

      <Table
        dataSource={rules}
        rowKey="id"
        style={{ marginTop: 16 }}
        columns={[
          { title: '名称', dataIndex: 'name' },
          { title: '触发器', dataIndex: 'trigger' },
          { title: '延迟(分)', dataIndex: 'delayMinutes' },
          { title: '动作', dataIndex: 'action' },
          { title: '启用', dataIndex: 'isActive', render: (v: boolean) => (v ? '是' : '否') },
          {
            title: '操作',
            render: (_: any, record: WorkflowRule) => (
              <Button size="small" danger onClick={() => handleDelete(record.id)}>删除</Button>
            ),
          },
        ]}
      />
    </Card>
  )
}
