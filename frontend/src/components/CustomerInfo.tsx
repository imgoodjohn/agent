import { useState, useEffect } from 'react'
import {
  Card,
  Descriptions,
  Tag,
  Space,
  Divider,
  List,
  Empty,
  Input,
  Button,
  message,
  Popconfirm,
  Select,
} from 'antd'
import {
  PhoneOutlined,
  MailOutlined,
  ShoppingCartOutlined,
  MessageOutlined,
  BookOutlined,
  EditOutlined,
  SaveOutlined,
  DeleteOutlined,
  PlusOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'
import CustomerTags from './CustomerTags'

interface Order {
  id: string
  orderNumber: string
  totalAmount: number
  status: string
  createdAt: string
  items?: { name?: string; quantity: number; price: number; product?: { name: string } }[]
}

interface Memory {
  id: string
  content: string
  source?: string
  tags?: string[]
  createdAt: string
  updatedAt: string
}

interface Customer {
  id: string
  phoneNumber: string
  name?: string
  email?: string
  notes?: string
  tags?: string[]
  createdAt?: string
}

interface Conversation {
  id: string
  status: string
  lastMessageAt?: string
  createdAt?: string
  messages?: any[]
}

export default function CustomerInfo({ customerId }: { customerId: string }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [orders, setOrders] = useState<Order[]>([])
  const [memories, setMemories] = useState<Memory[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [loading, setLoading] = useState(false)
  const [notes, setNotes] = useState('')
  const [editingNotes, setEditingNotes] = useState(false)
  const [memorySearch, setMemorySearch] = useState('')
  const [newMemoryContent, setNewMemoryContent] = useState('')
  const [newMemoryTags, setNewMemoryTags] = useState<string[]>([])
  const [editingMemory, setEditingMemory] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get(`/customers/${customerId}`)
      const data = res.data.customer
      setCustomer(data)
      setOrders(data.orders || [])
      setMemories(data.memories || [])
      setConversations(data.conversations || [])
      setNotes(data.notes || '')
    } catch {
      message.error('加载客户详情失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [customerId])

  const saveNotes = async () => {
    try {
      await api.patch(`/customers/${customerId}/notes`, { notes })
      message.success('备注已保存')
      setEditingNotes(false)
    } catch {
      message.error('保存失败')
    }
  }

  const createMemory = async () => {
    if (!newMemoryContent.trim()) return
    try {
      await api.post(`/customers/${customerId}/memories`, {
        content: newMemoryContent,
        source: 'manual',
        tags: newMemoryTags,
      })
      message.success('记忆已添加')
      setNewMemoryContent('')
      setNewMemoryTags([])
      load()
    } catch {
      message.error('添加失败')
    }
  }

  const updateMemory = async (memory: Memory) => {
    try {
      await api.put(`/customers/${customerId}/memories/${memory.id}`, {
        content: memory.content,
        tags: memory.tags,
      })
      message.success('记忆已更新')
      setEditingMemory(null)
      load()
    } catch {
      message.error('更新失败')
    }
  }

  const deleteMemory = async (memoryId: string) => {
    try {
      await api.delete(`/customers/${customerId}/memories/${memoryId}`)
      message.success('记忆已删除')
      load()
    } catch {
      message.error('删除失败')
    }
  }

  const filteredMemories = memories.filter((m) =>
    m.content.toLowerCase().includes(memorySearch.toLowerCase()) ||
    m.tags?.some((t) => t.toLowerCase().includes(memorySearch.toLowerCase()))
  )

  const getOrderStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      pending: 'orange',
      paid: 'blue',
      shipped: 'cyan',
      delivered: 'green',
      cancelled: 'red',
    }
    return colors[status] || 'default'
  }

  const getConversationStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      unread: 'red',
      read: 'blue',
      processing: 'orange',
      resolved: 'green',
      closed: 'default',
    }
    return colors[status] || 'default'
  }

  if (!customer) return <Empty description="选择客户查看详情" />

  return (
    <div style={{ padding: 16, height: '100%', overflowY: 'auto' }}>
      <Card title="客户信息" size="small" style={{ marginBottom: 16 }} loading={loading}>
        <Descriptions column={1} size="small">
          <Descriptions.Item label={<><PhoneOutlined /> 手机号</>}>
            {customer.phoneNumber}
          </Descriptions.Item>
          {customer.name && <Descriptions.Item label="姓名">{customer.name}</Descriptions.Item>}
          {customer.email && (
            <Descriptions.Item label={<><MailOutlined /> 邮箱</>}>
              {customer.email}
            </Descriptions.Item>
          )}
          {customer.createdAt && (
            <Descriptions.Item label="注册时间">
              {dayjs(customer.createdAt).format('YYYY-MM-DD HH:mm')}
            </Descriptions.Item>
          )}
        </Descriptions>

        {customer.tags && customer.tags.length > 0 && (
          <>
            <Divider style={{ margin: '12px 0' }} />
            <CustomerTags tags={customer.tags} showIcon />
          </>
        )}
      </Card>

      <Card title="客户备注（人工）" size="small" style={{ marginBottom: 16 }}>
        {editingNotes ? (
          <>
            <Input.TextArea
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="输入客服备注，仅人工可见"
            />
            <Button
              type="primary"
              size="small"
              icon={<SaveOutlined />}
              onClick={saveNotes}
              style={{ marginTop: 8, marginRight: 8 }}
            >
              保存
            </Button>
            <Button size="small" onClick={() => setEditingNotes(false)}>
              取消
            </Button>
          </>
        ) : (
          <>
            <div style={{ whiteSpace: 'pre-wrap', minHeight: 24 }}>{notes || '暂无备注'}</div>
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => setEditingNotes(true)}
              style={{ marginTop: 8 }}
            >
              编辑备注
            </Button>
          </>
        )}
      </Card>

      <Card
        title={
          <Space>
            <BookOutlined />
            Agent 记忆
          </Space>
        }
        size="small"
        style={{ marginBottom: 16 }}
      >
        <Input.Search
          placeholder="搜索记忆内容或标签"
          value={memorySearch}
          onChange={(e) => setMemorySearch(e.target.value)}
          style={{ marginBottom: 12 }}
          allowClear
        />
        <div style={{ marginBottom: 12 }}>
          <Input.TextArea
            rows={2}
            value={newMemoryContent}
            onChange={(e) => setNewMemoryContent(e.target.value)}
            placeholder="新增 agent 记忆"
            style={{ marginBottom: 8 }}
          />
          <Select
            mode="tags"
            placeholder="记忆标签"
            value={newMemoryTags}
            onChange={setNewMemoryTags}
            style={{ width: '100%', marginBottom: 8 }}
            allowClear
          />
          <Button type="primary" size="small" icon={<PlusOutlined />} onClick={createMemory}>
            添加记忆
          </Button>
        </div>
        <List
          size="small"
          dataSource={filteredMemories}
          renderItem={(memory) => (
            <List.Item
              actions={[
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  onClick={() => setEditingMemory(memory.id)}
                />,
                <Popconfirm
                  title="确认删除？"
                  onConfirm={() => deleteMemory(memory.id)}
                >
                  <Button size="small" danger icon={<DeleteOutlined />} />
                </Popconfirm>,
              ]}
            >
              {editingMemory === memory.id ? (
                <div style={{ width: '100%' }}>
                  <Input.TextArea
                    rows={2}
                    defaultValue={memory.content}
                    onBlur={(e) =>
                      updateMemory({ ...memory, content: e.target.value })
                    }
                  />
                </div>
              ) : (
                <List.Item.Meta
                  title={
                    <Space>
                      {memory.tags?.map((t) => <Tag key={t}>{t}</Tag>)}
                      <span style={{ fontSize: 12, color: '#999' }}>
                        {dayjs(memory.createdAt).format('MM-DD HH:mm')}
                      </span>
                    </Space>
                  }
                  description={memory.content}
                />
              )}
            </List.Item>
          )}
        />
      </Card>

      <Card
        title={
          <Space>
            <MessageOutlined />
            最近会话
          </Space>
        }
        size="small"
        style={{ marginBottom: 16 }}
      >
        {conversations.length > 0 ? (
          <List
            size="small"
            dataSource={conversations}
            renderItem={(conv) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <Space>
                      <Tag color={getConversationStatusColor(conv.status)}>{conv.status}</Tag>
                      <span>{dayjs(conv.lastMessageAt || conv.messages?.[conv.messages.length - 1]?.timestamp || conv.createdAt).format('MM-DD HH:mm')}</span>
                    </Space>
                  }
                  description={conv.messages?.[conv.messages.length - 1]?.content?.slice(0, 40) || '无消息'}
                />
              </List.Item>
            )}
          />
        ) : (
          <Empty description="暂无会话" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )}
      </Card>

      <Card
        title={
          <Space>
            <ShoppingCartOutlined />
            历史订单
          </Space>
        }
        size="small"
      >
        {orders.length > 0 ? (
          <List
            size="small"
            dataSource={orders}
            renderItem={(order) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <Space>
                      <span>{order.orderNumber}</span>
                      <Tag color={getOrderStatusColor(order.status)}>{order.status}</Tag>
                    </Space>
                  }
                  description={
                    <div>
                      <div style={{ color: '#ff4d4f', fontWeight: 'bold' }}>
                        ¥{Number(order.totalAmount).toFixed(2)}
                      </div>
                      {order.items && order.items.length > 0 && (
                        <div style={{ fontSize: 12, color: '#666' }}>
                          {order.items.map((item) => `${item.product?.name || item.name || '商品'} x${item.quantity}`).join(', ')}
                        </div>
                      )}
                      <div style={{ fontSize: 12, color: '#999' }}>
                        {dayjs(order.createdAt).format('YYYY-MM-DD HH:mm')}
                      </div>
                    </div>
                  }
                />
              </List.Item>
            )}
          />
        ) : (
          <Empty description="暂无订单" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )}
      </Card>
    </div>
  )
}
