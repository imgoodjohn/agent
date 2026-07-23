import { useState, useEffect } from 'react'
import { Card, Table, Button, Input, Space, Modal, Form, message, Tag } from 'antd'
import { SearchOutlined, PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons'
import api from '../utils/api'
import type { ColumnsType } from 'antd/es/table'

interface KnowledgeItem {
  id: string
  question: string
  answer: string
  category?: string
  tags: string[]
  createdAt: string
  updatedAt: string
}

export default function KnowledgePage() {
  const [items, setItems] = useState<KnowledgeItem[]>([])
  const [loading, setLoading] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [modalVisible, setModalVisible] = useState(false)
  const [editingItem, setEditingItem] = useState<KnowledgeItem | null>(null)
  const [form] = Form.useForm()

  const loadKnowledge = async () => {
    setLoading(true)
    try {
      const response = await api.get('/knowledge', {
        params: { search: searchText || undefined },
      })
      setItems(response.items)
    } catch (error) {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadKnowledge()
  }, [])

  const handleEdit = (item: KnowledgeItem) => {
    setEditingItem(item)
    form.setFieldsValue({
      question: item.question,
      answer: item.answer,
      category: item.category,
      tags: item.tags?.join(','),
    })
    setModalVisible(true)
  }

  const handleDelete = async (id: string) => {
    Modal.confirm({
      title: '确认删除',
      content: '确定要删除该知识库条目吗？',
      onOk: async () => {
        try {
          await api.delete(`/knowledge/${id}`)
          message.success('删除成功')
          loadKnowledge()
        } catch (error) {
          message.error('删除失败')
        }
      },
    })
  }

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      const data = {
        ...values,
        tags: values.tags ? values.tags.split(',').map((t: string) => t.trim()) : [],
      }

      if (editingItem) {
        await api.put(`/knowledge/${editingItem.id}`, data)
        message.success('更新成功')
      } else {
        await api.post('/knowledge', data)
        message.success('创建成功')
      }

      setModalVisible(false)
      form.resetFields()
      setEditingItem(null)
      loadKnowledge()
    } catch (error) {
      message.error('操作失败')
    }
  }

  const columns: ColumnsType<KnowledgeItem> = [
    {
      title: '问题',
      dataIndex: 'question',
      key: 'question',
      width: 300,
      ellipsis: true,
    },
    {
      title: '答案',
      dataIndex: 'answer',
      key: 'answer',
      ellipsis: true,
      render: (text: string) => (
        <div style={{ maxWidth: 400 }}>{text}</div>
      ),
    },
    {
      title: '分类',
      dataIndex: 'category',
      key: 'category',
      width: 120,
    },
    {
      title: '标签',
      dataIndex: 'tags',
      key: 'tags',
      width: 200,
      render: (tags: string[]) => (
        <Space size={[0, 8]} wrap>
          {tags?.map((tag) => (
            <Tag key={tag} color="blue">
              {tag}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 180,
      render: (date: string) => new Date(date).toLocaleString(),
    },
    {
      title: '操作',
      key: 'action',
      width: 150,
      fixed: 'right',
      render: (_, record) => (
        <Space>
          <Button type="link" icon={<EditOutlined />} onClick={() => handleEdit(record)}>
            编辑
          </Button>
          <Button type="link" danger icon={<DeleteOutlined />} onClick={() => handleDelete(record.id)}>
            删除
          </Button>
        </Space>
      ),
    },
  ]

  return (
    <Card>
      <Space style={{ marginBottom: 16 }}>
        <Input
          placeholder="搜索知识库（问题/答案/标签）"
          prefix={<SearchOutlined />}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onPressEnter={loadKnowledge}
          style={{ width: 300 }}
        />
        <Button type="primary" onClick={loadKnowledge}>
          搜索
        </Button>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditingItem(null)
            form.resetFields()
            setModalVisible(true)
          }}
        >
          新增条目
        </Button>
      </Space>

      <Table
        columns={columns}
        dataSource={items}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 20 }}
        scroll={{ x: 1300 }}
      />

      <Modal
        title={editingItem ? '编辑知识库条目' : '新增知识库条目'}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => {
          setModalVisible(false)
          form.resetFields()
          setEditingItem(null)
        }}
        width={700}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="question"
            label="问题"
            rules={[{ required: true, message: '请输入问题' }]}
          >
            <Input.TextArea rows={2} placeholder="请输入问题" />
          </Form.Item>
          <Form.Item
            name="answer"
            label="答案"
            rules={[{ required: true, message: '请输入答案' }]}
          >
            <Input.TextArea rows={5} placeholder="请输入答案" />
          </Form.Item>
          <Form.Item name="category" label="分类">
            <Input placeholder="例如：售后,产品,物流" />
          </Form.Item>
          <Form.Item name="tags" label="标签（逗号分隔）">
            <Input placeholder="例如：退货,换货,质保" />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  )
}
