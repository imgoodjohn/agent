import { useEffect, useState } from 'react'
import { Card, Table, Button, Form, Input, Select, Switch, Modal, message, Space, Tag } from 'antd'
import api from '../utils/api'
import { formatLocalTime } from '../utils/time'

interface User {
  id: string
  email: string
  name?: string
  role: 'admin' | 'agent'
  isActive: boolean
  takeoverCount: number
  createdAt: string
}

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const [form] = Form.useForm()

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/users')
      setUsers(res.data.users || [])
    } catch {
      message.error('加载用户失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleSubmit = async (values: any) => {
    try {
      if (editing) {
        await api.put(`/users/${editing.id}`, values)
        message.success('用户已更新')
      } else {
        await api.post('/users', values)
        message.success('用户已创建')
      }
      form.resetFields()
      setModalOpen(false)
      setEditing(null)
      load()
    } catch {
      message.error('保存失败')
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/users/${id}`)
      message.success('已删除')
      load()
    } catch {
      message.error('删除失败')
    }
  }

  const openCreate = () => {
    form.resetFields()
    form.setFieldsValue({ role: 'agent', isActive: true })
    setEditing(null)
    setModalOpen(true)
  }

  const openEdit = (record: User) => {
    setEditing(record)
    form.setFieldsValue({ email: record.email, name: record.name, role: record.role, isActive: record.isActive })
    setModalOpen(true)
  }

  const columns = [
    { title: '邮箱', dataIndex: 'email' },
    { title: '名称', dataIndex: 'name', render: (v?: string) => v || '-' },
    {
      title: '角色',
      dataIndex: 'role',
      render: (v: string) => (v === 'admin' ? <Tag color="red">管理员</Tag> : <Tag color="blue">客服</Tag>),
    },
    {
      title: '状态',
      dataIndex: 'isActive',
      render: (v: boolean) => (v ? <Tag color="green">启用</Tag> : <Tag>禁用</Tag>),
    },
    {
      title: '接管次数',
      dataIndex: 'takeoverCount',
      sorter: (a: User, b: User) => (a.takeoverCount || 0) - (b.takeoverCount || 0),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      render: (v: string) => formatLocalTime(v, { year: 'numeric', month: '2-digit', day: '2-digit', timeZoneName: undefined }),
    },
    {
      title: '操作',
      render: (_: any, record: User) => (
        <Space>
          <Button size="small" onClick={() => openEdit(record)}>编辑</Button>
          <Button size="small" danger onClick={() => handleDelete(record.id)}>删除</Button>
        </Space>
      ),
    },
  ]

  return (
    <Card
      title="用户管理"
      extra={<Button type="primary" onClick={openCreate}>新增用户</Button>}
      loading={loading}
    >
      <Table dataSource={users} rowKey="id" columns={columns} pagination={{ pageSize: 10 }} />

      <Modal
        title={editing ? '编辑用户' : '新增用户'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item name="email" label="邮箱" rules={[{ required: true, type: 'email' }]}>
            <Input disabled={!!editing} />
          </Form.Item>
          <Form.Item name="name" label="名称">
            <Input />
          </Form.Item>
          <Form.Item name="role" label="角色" rules={[{ required: true }]} initialValue="agent">
            <Select options={[
              { value: 'agent', label: '客服' },
              { value: 'admin', label: '管理员' },
            ]} />
          </Form.Item>
          <Form.Item name="isActive" label="启用" valuePropName="checked" initialValue={true}>
            <Switch />
          </Form.Item>
          <Form.Item name="password" label={editing ? '密码（留空不修改）' : '密码'} rules={editing ? [] : [{ required: true, min: 6 }]}>
            <Input.Password />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  )
}
