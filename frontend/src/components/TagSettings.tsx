import { useState, useEffect } from 'react'
import { Card, Table, Button, Form, Input, Tag, message, Popconfirm } from 'antd'
import api from '../utils/api'

interface TagDef {
  id: string
  name: string
  color?: string | null
}

export default function TagSettings() {
  const [tags, setTags] = useState<TagDef[]>([])
  const [loading, setLoading] = useState(false)
  const [form] = Form.useForm()

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/tags')
      setTags(res.data.tags || [])
    } catch {
      message.error('加载标签失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleAdd = async (values: any) => {
    try {
      const id = values.id.trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_\-:]/g, '').slice(0, 50)
      if (!id) {
        message.error('ID 只能包含英文、数字、下划线、冒号')
        return
      }
      await api.post('/tags', { id, name: values.name, color: values.color })
      message.success('标签已创建')
      form.resetFields()
      load()
    } catch {
      message.error('创建失败，ID 可能已存在')
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/tags/${id}`)
      message.success('已删除')
      load()
    } catch {
      message.error('删除失败')
    }
  }

  return (
    <Card title="标签管理" loading={loading}>
      <Form form={form} layout="inline" onFinish={handleAdd} style={{ marginBottom: 16 }}>
        <Form.Item name="id" rules={[{ required: true, message: '请输入英文 ID' }]}>
          <Input placeholder="英文 ID，如 vip" />
        </Form.Item>
        <Form.Item name="name" rules={[{ required: true, message: '请输入中文名称' }]}>
          <Input placeholder="中文名称，如 VIP 客户" />
        </Form.Item>
        <Form.Item name="color">
          <Input placeholder="颜色，如 red/gold/blue" />
        </Form.Item>
        <Form.Item>
          <Button type="primary" htmlType="submit">新增</Button>
        </Form.Item>
      </Form>

      <Table
        dataSource={tags}
        rowKey="id"
        pagination={{ pageSize: 10 }}
        columns={[
          { title: 'ID', dataIndex: 'id' },
          { title: '名称', dataIndex: 'name' },
          {
            title: '颜色',
            dataIndex: 'color',
            render: (v: string, _record: TagDef) => (
              <Tag color={v || 'blue'}>{v || '默认'}</Tag>
            ),
          },
          {
            title: '操作',
            render: (_: any, record: TagDef) => (
              <Popconfirm title="确认删除？" onConfirm={() => handleDelete(record.id)}>
                <Button size="small" danger>删除</Button>
              </Popconfirm>
            ),
          },
        ]}
      />
    </Card>
  )
}
