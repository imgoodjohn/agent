import { useState, useEffect } from 'react'
import {
  Descriptions,
  Tag,
  Space,
  Divider,
  List,
  Empty,
  Input,
  Button,
  message,
  Spin,
  Typography,
} from 'antd'
import {
  PhoneOutlined,
  MailOutlined,
  SaveOutlined,
  UserOutlined,
  ClockCircleOutlined,
  IdcardOutlined,
  CloseOutlined,
} from '@ant-design/icons'
import api from '../utils/api'
import { formatLocalTime } from '../utils/time'
import CustomerTags from './CustomerTags'

interface Memory {
  id: string
  content: string
  source?: string
  tags?: string[]
  createdAt: string
}

interface OrderItem {
  product: { name: string }
  quantity: number
}

interface Order {
  id: string
  orderNumber: string
  status: string
  totalAmount: number
  orderType?: string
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
  memories?: Memory[]
  orders?: Order[]
}

const INTENT_LABELS: Record<string, string> = {
  hot_lead: '高意向',
  'intent:hot_lead': '高意向',
  payment: '待付款',
  'intent:payment': '待付款',
  general_inquiry: '咨询中',
  'intent:general_inquiry': '咨询中',
  lost_customer: '已流失',
  'intent:lost_customer': '已流失',
}

const INTENT_COLORS: Record<string, string> = {
  hot_lead: 'red',
  'intent:hot_lead': 'red',
  payment: 'gold',
  'intent:payment': 'gold',
  general_inquiry: 'blue',
  'intent:general_inquiry': 'blue',
  lost_customer: 'default',
  'intent:lost_customer': 'default',
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: '待支付',
  appointment_pending: '预约中',
  paid: '已支付',
  shipped: '已发货',
  delivered: '已送达',
  cancelled: '已取消',
  no_answer: '未回复',
  abandoned: '已流失',
}

const ORDER_STATUS_COLORS: Record<string, string> = {
  pending: 'orange',
  appointment_pending: 'blue',
  paid: 'cyan',
  shipped: 'geekblue',
  delivered: 'green',
  cancelled: 'red',
  no_answer: 'default',
  abandoned: 'default',
}

export default function CustomerInfo({
  customerId,
  sessionSkus,
}: {
  customerId: string
  sessionSkus?: string[]
}) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [loading, setLoading] = useState(false)
  const [notes, setNotes] = useState('')
  const [editingNotes, setEditingNotes] = useState(false)
  const [savingNotes, setSavingNotes] = useState(false)
  const [memoryOpen, setMemoryOpen] = useState(false)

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
    setMemoryOpen(false)
    setEditingNotes(false)
  }, [customerId])

  const saveNotes = async () => {
    setSavingNotes(true)
    try {
      await api.patch(`/customers/${customerId}/notes`, { notes })
      message.success('备注已保存')
      setEditingNotes(false)
    } catch {
      message.error('保存失败')
    } finally {
      setSavingNotes(false)
    }
  }

  if (!customer && !loading) return <Empty description="选择客户查看详情" style={{ paddingTop: 40 }} />

  const memories = customer?.memories || []
  const customerTags = (customer?.tags || []).filter(
    (t) => !t.startsWith('intent:') && !['hot_lead', 'payment', 'general_inquiry', 'lost_customer'].includes(t)
  )

  return (
    <Spin spinning={loading}>
      <div style={{ padding: '12px 14px', fontSize: 13 }}>

        {/* ── 基本信息 ── */}
        <Descriptions column={1} size="small" colon style={{ marginBottom: 4 }}>
          {customer?.name && (
            <Descriptions.Item label={<Space size={4}><UserOutlined style={{ color: '#8c8c8c' }} />姓名</Space>}>
              <strong>{customer.name}</strong>
            </Descriptions.Item>
          )}
          <Descriptions.Item label={<Space size={4}><PhoneOutlined style={{ color: '#8c8c8c' }} />手机号</Space>}>
            <Typography.Text copyable={{ text: customer?.phoneNumber }}>
              {customer?.phoneNumber}
            </Typography.Text>
          </Descriptions.Item>
          {customer?.email && (
            <Descriptions.Item label={<Space size={4}><MailOutlined style={{ color: '#8c8c8c' }} />邮箱</Space>}>
              {customer.email}
            </Descriptions.Item>
          )}
          {customer?.totalSpent !== undefined && Number(customer.totalSpent) > 0 && (
            <Descriptions.Item label="累计消费">
              <strong style={{ color: '#389e0d' }}>¥{Number(customer.totalSpent).toFixed(2)}</strong>
            </Descriptions.Item>
          )}
          {customer?.lastContactAt && (
            <Descriptions.Item label={<Space size={4}><ClockCircleOutlined style={{ color: '#8c8c8c' }} />最近联系</Space>}>
              {formatLocalTime(customer.lastContactAt, {
                year: undefined,
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                timeZoneName: undefined,
              })}
            </Descriptions.Item>
          )}
          {customer?.createdAt && (
            <Descriptions.Item label={<Space size={4}><IdcardOutlined style={{ color: '#8c8c8c' }} />注册</Space>}>
              {formatLocalTime(customer.createdAt, {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: undefined,
                minute: undefined,
                timeZoneName: undefined,
              })}
            </Descriptions.Item>
          )}
        </Descriptions>

        {/* 意向标签 */}
        {customer?.intentTag && (
          <div style={{ marginBottom: 8 }}>
            <Tag color={INTENT_COLORS[customer.intentTag] || 'blue'}>
              {INTENT_LABELS[customer.intentTag] || customer.intentTag}
            </Tag>
          </div>
        )}

        {/* 客户标签 */}
        {customerTags.length > 0 && (
          <div style={{ marginBottom: 8 }}>
            <CustomerTags tags={customerTags} size="small" />
          </div>
        )}

        {/* 本次会话 SKU */}
        {sessionSkus && sessionSkus.length > 0 && (
          <>
            <Divider style={{ margin: '8px 0' }} />
            <div style={{ marginBottom: 4, fontSize: 11, color: '#8c8c8c', textTransform: 'uppercase', letterSpacing: 1 }}>
              本次会话 SKU
            </div>
            <Space wrap size={4} style={{ marginBottom: 4 }}>
              {sessionSkus.map((sku) => (
                <Tag key={sku} color="cyan" style={{ fontSize: 12 }}>{sku}</Tag>
              ))}
            </Space>
          </>
        )}

        {/* ── 备注 ── */}
        <Divider style={{ margin: '10px 0' }} />
        <div style={{ marginBottom: 4, fontSize: 11, color: '#8c8c8c', textTransform: 'uppercase', letterSpacing: 1 }}>
          备注
        </div>
        {editingNotes ? (
          <div>
            <Input.TextArea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="输入客户备注"
              style={{ fontSize: 13 }}
            />
            <Space style={{ marginTop: 6 }}>
              <Button
                type="primary"
                size="small"
                icon={<SaveOutlined />}
                onClick={saveNotes}
                loading={savingNotes}
              >
                保存
              </Button>
              <Button size="small" icon={<CloseOutlined />} onClick={() => setEditingNotes(false)}>
                取消
              </Button>
            </Space>
          </div>
        ) : (
          <div
            style={{ whiteSpace: 'pre-wrap', minHeight: 20, color: notes ? undefined : '#bfbfbf', cursor: 'pointer', fontSize: 13 }}
            onClick={() => setEditingNotes(true)}
          >
            {notes || '点击添加备注'}
          </div>
        )}

        {/* ── 订单 ── */}
        {customer?.orders && customer.orders.length > 0 && (
          <>
            <Divider style={{ margin: '10px 0' }} />
            <div style={{ marginBottom: 6 }}>
              <span style={{ fontSize: 11, color: '#8c8c8c', textTransform: 'uppercase', letterSpacing: 1 }}>
                订单
              </span>
            </div>
            <List
              size="small"
              dataSource={customer.orders.slice(0, 10)}
              renderItem={(order) => (
                <List.Item style={{ padding: '6px 0', borderBottom: '1px solid #f0f0f0' }}>
                  <div style={{ width: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                      <span style={{ fontSize: 12, fontWeight: 500 }}>{order.orderNumber}</span>
                      <Tag color={ORDER_STATUS_COLORS[order.status] || 'default'} style={{ fontSize: 11, margin: 0 }}>
                        {ORDER_STATUS_LABELS[order.status] || order.status}
                      </Tag>
                    </div>
                    <div style={{ fontSize: 11, color: '#8c8c8c', marginBottom: 2 }}>
                      {order.items.map((item) => `${item.product.name} x${item.quantity}`).join('， ')}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 12, color: '#ff4d4f', fontWeight: 500 }}>
                        ¥{Number(order.totalAmount).toFixed(2)}
                      </span>
                      <span style={{ fontSize: 11, color: '#bfbfbf' }}>
                        {formatLocalTime(order.createdAt, { year: undefined, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: undefined })}
                      </span>
                    </div>
                  </div>
                </List.Item>
              )}
            />
          </>
        )}

        {/* ── Agent 记忆 ── */}
        {memories.length > 0 && (
          <>
            <Divider style={{ margin: '10px 0' }} />
            <div
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, cursor: 'pointer' }}
              onClick={() => setMemoryOpen((v) => !v)}
            >
              <span style={{ fontSize: 11, color: '#8c8c8c', textTransform: 'uppercase', letterSpacing: 1 }}>
                Agent 记忆
              </span>
              <Tag style={{ fontSize: 11 }}>{memories.length}</Tag>
            </div>
            {memoryOpen && (
              <List
                size="small"
                dataSource={memories.slice(0, 10)}
                renderItem={(m) => (
                  <List.Item style={{ padding: '4px 0', borderBottom: '1px solid #f0f0f0' }}>
                    <div style={{ width: '100%' }}>
                      <div style={{ fontSize: 12, color: '#666', marginBottom: 2, lineHeight: '1.4' }}>
                        {m.content}
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                        {m.tags?.map((t) => <Tag key={t} style={{ fontSize: 11, margin: 0 }}>{t}</Tag>)}
                        <span style={{ fontSize: 11, color: '#bfbfbf', marginLeft: 'auto' }}>
                          {formatLocalTime(m.createdAt, { year: undefined, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: undefined })}
                        </span>
                      </div>
                    </div>
                  </List.Item>
                )}
              />
            )}
          </>
        )}
      </div>
    </Spin>
  )
}
