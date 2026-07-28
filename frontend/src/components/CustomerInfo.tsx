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
  Tabs,
  Table,
  Badge,
} from 'antd'
import {
  PhoneOutlined,
  MailOutlined,
  BookOutlined,
  EditOutlined,
  SaveOutlined,
  UserOutlined,
  ClockCircleOutlined,
  IdcardOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons'
import api from '../utils/api'
import { formatLocalTime } from '../utils/time'
import CustomerTags from './CustomerTags'
import SystemDataPanel from './SystemDataPanel'
import type { ColumnsType } from 'antd/es/table'

interface Memory {
  id: string
  content: string
  source?: string
  tags?: string[]
  createdAt: string
  updatedAt: string
}

interface OrderItem {
  id: string
  quantity: number
  unitPrice: number
  product?: { name: string }
}

interface Order {
  id: string
  status: string
  totalAmount: number
  createdAt: string
  items: OrderItem[]
}

interface Customer {
  id: string
  phoneNumber: string
  name?: string
  email?: string
  notes?: string
  tags?: string[]
  createdAt?: string
  totalSpent?: number
  lastContactAt?: string | null
  intentTag?: string | null
  orders?: Order[]
  memories?: Memory[]
}

const ORDER_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending: { label: '待处理', color: 'orange' },
  appointment_pending: { label: '待预约', color: 'blue' },
  delivered: { label: '已完成', color: 'green' },
  cancelled: { label: '已取消', color: 'default' },
  no_answer: { label: '未接通', color: 'red' },
  abandoned: { label: '已放弃', color: 'volcano' },
}

export default function CustomerInfo({ customerId, sessionSkus }: { customerId: string; sessionSkus?: string[] }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [loading, setLoading] = useState(false)
  const [notes, setNotes] = useState('')
  const [editingNotes, setEditingNotes] = useState(false)
  const [memorySearch, setMemorySearch] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get(`/customers/${customerId}`)
      const data = res.data.customer
      setCustomer(data)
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

  if (!customer) return <Empty description="选择客户查看详情" />

  const memories = customer.memories || []
  const filteredMemories = memories.filter(
    (m) =>
      m.content.toLowerCase().includes(memorySearch.toLowerCase()) ||
      m.tags?.some((t) => t.toLowerCase().includes(memorySearch.toLowerCase()))
  )

  const orderColumns: ColumnsType<Order> = [
    {
      title: '订单 ID',
      dataIndex: 'id',
      key: 'id',
      width: 120,
      ellipsis: true,
      render: (id: string) => <span style={{ fontSize: 12, color: '#888' }}>{id.slice(-8)}</span>,
    },
    {
      title: '商品',
      key: 'items',
      render: (_, record) =>
        record.items.map((item) => (
          <div key={item.id} style={{ fontSize: 12 }}>
            {item.product?.name || '—'} × {item.quantity}
          </div>
        )),
    },
    {
      title: '金额',
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      width: 90,
      render: (v: number) => `¥${Number(v).toFixed(2)}`,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (status: string) => {
        const s = ORDER_STATUS_LABELS[status] || { label: status, color: 'default' }
        return <Tag color={s.color}>{s.label}</Tag>
      },
    },
    {
      title: '时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 110,
      render: (d: string) =>
        formatLocalTime(d, {
          year: undefined,
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          timeZoneName: undefined,
        }),
    },
  ]

  const basicInfoTab = (
    <div style={{ padding: '0 4px' }}>
      <Card size="small" loading={loading} style={{ marginBottom: 12 }}>
        <Descriptions column={1} size="small" colon>
          <Descriptions.Item label={<Space size={4}><IdcardOutlined />客户 ID</Space>}>
            <span style={{ fontSize: 12, color: '#888' }}>{customer.id}</span>
          </Descriptions.Item>
          <Descriptions.Item label={<Space size={4}><PhoneOutlined />手机号</Space>}>
            {customer.phoneNumber}
          </Descriptions.Item>
          {customer.name && (
            <Descriptions.Item label={<Space size={4}><UserOutlined />姓名</Space>}>
              {customer.name}
            </Descriptions.Item>
          )}
          {customer.email && (
            <Descriptions.Item label={<Space size={4}><MailOutlined />邮箱</Space>}>
              {customer.email}
            </Descriptions.Item>
          )}
          {customer.createdAt && (
            <Descriptions.Item label={<Space size={4}><ClockCircleOutlined />注册时间</Space>}>
              {formatLocalTime(customer.createdAt, {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                timeZoneName: undefined,
              })}
            </Descriptions.Item>
          )}
          {customer.lastContactAt && (
            <Descriptions.Item label={<Space size={4}><ClockCircleOutlined />最近联系</Space>}>
              {formatLocalTime(customer.lastContactAt, {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                timeZoneName: undefined,
              })}
            </Descriptions.Item>
          )}
          {customer.totalSpent !== undefined && (
            <Descriptions.Item label="累计消费">
              ¥{Number(customer.totalSpent).toFixed(2)}
            </Descriptions.Item>
          )}
          {customer.intentTag && (
            <Descriptions.Item label="意向等级">
              <Tag color="blue">{customer.intentTag}</Tag>
            </Descriptions.Item>
          )}
        </Descriptions>

        {customer.tags && customer.tags.length > 0 && (
          <>
            <Divider style={{ margin: '12px 0' }} />
            <div style={{ marginBottom: 4, fontSize: 12, color: '#888' }}>客户标签</div>
            <CustomerTags tags={customer.tags} />
          </>
        )}

        {sessionSkus && sessionSkus.length > 0 && (
          <>
            <Divider style={{ margin: '12px 0' }} />
            <div style={{ marginBottom: 4, fontSize: 12, color: '#888' }}>本次会话 SKU</div>
            <Space wrap>
              {sessionSkus.map((sku) => (
                <Tag key={sku} color="cyan">{sku}</Tag>
              ))}
            </Space>
          </>
        )}
      </Card>

      <Card title={<Space><EditOutlined />备注</Space>} size="small">
        {editingNotes ? (
          <>
            <Input.TextArea
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="输入客户备注"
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
    </div>
  )

  const memoriesTab = (
    <div style={{ padding: '0 4px' }}>
      <Input.Search
        placeholder="搜索记忆内容或标签"
        value={memorySearch}
        onChange={(e) => setMemorySearch(e.target.value)}
        style={{ marginBottom: 12 }}
        allowClear
      />
      <List
        size="small"
        dataSource={filteredMemories}
        locale={{ emptyText: '暂无记忆' }}
        renderItem={(memory) => (
          <List.Item>
            <List.Item.Meta
              title={
                <Space>
                  {memory.tags?.map((t) => <Tag key={t}>{t}</Tag>)}
                  <span style={{ fontSize: 12, color: '#999' }}>
                    {formatLocalTime(memory.createdAt, {
                      year: undefined,
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZoneName: undefined,
                    })}
                  </span>
                </Space>
              }
              description={memory.content}
            />
          </List.Item>
        )}
      />
    </div>
  )

  const ordersTab = (
    <div style={{ padding: '0 4px' }}>
      <Table
        size="small"
        columns={orderColumns}
        dataSource={customer.orders || []}
        rowKey="id"
        pagination={false}
        locale={{ emptyText: '暂无订单' }}
        scroll={{ x: 480 }}
      />
    </div>
  )

  const systemTab = (
    <div style={{ padding: '0 4px' }}>
      <SystemDataPanel customerId={customerId} />
    </div>
  )

  return (
    <div style={{ padding: 8, height: '100%', overflowY: 'auto' }}>
      <Tabs
        size="small"
        items={[
          {
            key: 'basic',
            label: <Space size={4}><UserOutlined />基本信息</Space>,
            children: basicInfoTab,
          },
          {
            key: 'memories',
            label: (
              <Space size={4}>
                <BookOutlined />
                记忆
                {memories.length > 0 && (
                  <Badge count={memories.length} size="small" offset={[0, 0]} />
                )}
              </Space>
            ),
            children: memoriesTab,
          },
          {
            key: 'orders',
            label: (
              <Space size={4}>
                <ShoppingCartOutlined />
                订单
                {customer.orders && customer.orders.length > 0 && (
                  <Badge count={customer.orders.length} size="small" offset={[0, 0]} />
                )}
              </Space>
            ),
            children: ordersTab,
          },
          {
            key: 'system',
            label: '系统数据',
            children: systemTab,
          },
        ]}
      />
    </div>
  )
}
