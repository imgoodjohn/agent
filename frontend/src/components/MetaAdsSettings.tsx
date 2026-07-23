import { useState, useEffect } from 'react'
import { Card, Table, Button, Form, Input, Switch, Space, message, Modal, InputNumber, Select } from 'antd'
import api from '../utils/api'

interface AdAccount {
  id: string
  name: string
  accountId: string
  isActive: boolean
}

interface BudgetRule {
  id: string
  name: string
  metric: string
  operator: string
  threshold: number
  action: string
  amount?: number
  isActive: boolean
}

export default function MetaAdsSettings() {
  const [accounts, setAccounts] = useState<AdAccount[]>([])
  const [rules, setRules] = useState<BudgetRule[]>([])
  const [loading, setLoading] = useState(false)
  const [accountForm] = Form.useForm()
  const [ruleForm] = Form.useForm()

  const load = async () => {
    setLoading(true)
    try {
      const [aRes, rRes] = await Promise.all([
        api.get('/meta/accounts'),
        api.get('/meta/budget-rules'),
      ])
      setAccounts(aRes.data.accounts)
      setRules(rRes.data.rules)
    } catch (error) {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleAddAccount = async (values: any) => {
    try {
      await api.post('/meta/accounts', values)
      message.success('账户已添加')
      accountForm.resetFields()
      load()
    } catch (error) {
      message.error('添加失败')
    }
  }

  const handleDeleteAccount = async (id: string) => {
    try {
      await api.delete(`/meta/accounts/${id}`)
      message.success('已删除')
      load()
    } catch (error) {
      message.error('删除失败')
    }
  }

  const handleAddRule = async (values: any) => {
    try {
      await api.post('/meta/budget-rules', values)
      message.success('规则已添加')
      ruleForm.resetFields()
      load()
    } catch (error) {
      message.error('添加失败')
    }
  }

  const handleDeleteRule = async (id: string) => {
    try {
      await api.delete(`/meta/budget-rules/${id}`)
      message.success('已删除')
      load()
    } catch (error) {
      message.error('删除失败')
    }
  }

  const handleSync = async (id: string) => {
    try {
      await api.post(`/meta/sync/${id}`)
      message.success('同步已触发')
      load()
    } catch (error) {
      message.error('同步失败')
    }
  }

  const handleApplyRules = async () => {
    try {
      await api.post('/meta/apply-budget-rules')
      message.success('预算规则已应用')
      load()
    } catch (error) {
      message.error('应用失败')
    }
  }

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Card title="Meta 广告账户" loading={loading}>
        <Form form={accountForm} layout="inline" onFinish={handleAddAccount}>
          <Form.Item name="name" rules={[{ required: true }]}>
            <Input placeholder="账户名称" />
          </Form.Item>
          <Form.Item name="accountId" rules={[{ required: true }]}>
            <Input placeholder="act_xxx 或 数字 ID" />
          </Form.Item>
          <Form.Item name="accessToken" rules={[{ required: true }]}>
            <Input.Password placeholder="Access Token" />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit">添加</Button>
          </Form.Item>
        </Form>

        <Table
          dataSource={accounts}
          rowKey="id"
          style={{ marginTop: 16 }}
          columns={[
            { title: '名称', dataIndex: 'name' },
            { title: '账户 ID', dataIndex: 'accountId' },
            { title: '状态', dataIndex: 'isActive', render: (v: boolean) => (v ? '启用' : '禁用') },
            {
              title: '操作',
              render: (_: any, record: AdAccount) => (
                <Space>
                  <Button size="small" onClick={() => handleSync(record.id)}>同步</Button>
                  <Button size="small" danger onClick={() => handleDeleteAccount(record.id)}>删除</Button>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Card
        title="预算自动调控规则"
        extra={<Button type="primary" onClick={handleApplyRules}>立即应用规则</Button>}
        loading={loading}
      >
        <Form form={ruleForm} layout="inline" onFinish={handleAddRule}>
          <Form.Item name="name" rules={[{ required: true }]}>
            <Input placeholder="规则名称" />
          </Form.Item>
          <Form.Item name="metric" initialValue="cpl" rules={[{ required: true }]}>
            <Select style={{ width: 100 }} options={[{ value: 'cpl' }, { value: 'spend' }, { value: 'roas' }]} />
          </Form.Item>
          <Form.Item name="operator" initialValue="gt" rules={[{ required: true }]}>
            <Select style={{ width: 80 }} options={[{ value: 'gt', label: '>' }, { value: 'lt', label: '<' }, { value: 'eq', label: '=' }]} />
          </Form.Item>
          <Form.Item name="threshold" rules={[{ required: true }]}>
            <InputNumber placeholder="阈值" />
          </Form.Item>
          <Form.Item name="action" initialValue="decrease" rules={[{ required: true }]}>
            <Select style={{ width: 110 }} options={[{ value: 'increase', label: '上浮' }, { value: 'decrease', label: '下调' }, { value: 'pause', label: '暂停' }]} />
          </Form.Item>
          <Form.Item name="amount">
            <InputNumber placeholder="调整金额" />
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
            { title: '指标', dataIndex: 'metric' },
            { title: '操作', dataIndex: 'operator', render: (v: string) => ({ gt: '>', lt: '<', eq: '=' }[v]) },
            { title: '阈值', dataIndex: 'threshold' },
            { title: '动作', dataIndex: 'action' },
            { title: '金额', dataIndex: 'amount' },
            {
              title: '操作',
              render: (_: any, record: BudgetRule) => (
                <Button size="small" danger onClick={() => handleDeleteRule(record.id)}>删除</Button>
              ),
            },
          ]}
        />
      </Card>
    </Space>
  )
}
