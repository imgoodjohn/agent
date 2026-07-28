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
} from '@ant-design/icons'
import api from '../utils/api'
import { formatLocalTime } from '../utils/time'
import CustomerTags from './CustomerTags'
import SystemDataPanel from './SystemDataPanel'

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
  totalSpent?: number
  lastContactAt?: string | null
  intentTag?: string | null
}

export default function CustomerInfo({ customerId, sessionSkus }: { customerId: string; sessionSkus?: string[] }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [memories, setMemories] = useState<Memory[]>([])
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
      setMemories(data.memories || [])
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

  const filteredMemories = memories.filter((m) =>
    m.content.toLowerCase().includes(memorySearch.toLowerCase()) ||
    m.tags?.some((t) => t.toLowerCase().includes(memorySearch.toLowerCase()))
  )

  if (!customer) return <Empty description="选择客户查看详情" />

  return (
    <div style={{ padding: 16, height: '100%', overflowY: 'auto' }}>
      <Card title={<Space><UserOutlined />客户信息</Space>} size="small" style={{ marginBottom: 16 }} loading={loading}>
        <Descriptions column={1} size="small" colon>
          <Descriptions.Item label={<Space size={4}><IdcardOutlined />客户 ID</Space>}>
            {customer.id}
          </Descriptions.Item>
          <Descriptions.Item label={<Space size={4}><PhoneOutlined />手机号</Space>}>
            {customer.phoneNumber}
          </Descriptions.Item>
          {customer.name && (
            <Descriptions.Item label={<Space size={4}><UserOutlined />姓名</Space>}>{customer.name}</Descriptions.Item>
          )}
          {customer.email && (
            <Descriptions.Item label={<Space size={4}><MailOutlined />邮箱</Space>}>
              {customer.email}
            </Descriptions.Item>
          )}
          {customer.createdAt && (
            <Descriptions.Item label={<Space size={4}><ClockCircleOutlined />注册时间</Space>}>
              {formatLocalTime(customer.createdAt, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: undefined })}
            </Descriptions.Item>
          )}
          {customer.lastContactAt && (
            <Descriptions.Item label={<Space size={4}><ClockCircleOutlined />最近联系</Space>}>
              {formatLocalTime(customer.lastContactAt, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: undefined })}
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
            <Space size={4}>客户标签</Space>
            <div style={{ marginTop: 8 }}><CustomerTags tags={customer.tags} /></div>
          </>
        )}

        {sessionSkus && sessionSkus.length > 0 && (
          <>
            <Divider style={{ margin: '12px 0' }} />
            <Space size={4} style={{ marginBottom: 8 }}>
              <Tag color="blue">本次会话 SKU</Tag>
            </Space>
            <Space wrap>
              {sessionSkus.map((sku) => (
                <Tag key={sku} color="cyan">{sku}</Tag>
              ))}
            </Space>
          </>
        )}
      </Card>

      <Card title={<Space><EditOutlined />客户备注</Space>} size="small" style={{ marginBottom: 16 }}>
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

      <Card
        title={
          <Space>
            <BookOutlined />
            Agent 记忆（只读）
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
        <List
          size="small"
          dataSource={filteredMemories}
          renderItem={(memory) => (
            <List.Item>
              <List.Item.Meta
                title={
                  <Space>
                    {memory.tags?.map((t) => <Tag key={t}>{t}</Tag>)}
                    <span style={{ fontSize: 12, color: '#999' }}>
                      {formatLocalTime(memory.createdAt, { year: undefined, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: undefined })}
                    </span>
                  </Space>
                }
                description={memory.content}
              />
            </List.Item>
          )}
        />
      </Card>

      <SystemDataPanel customerId={customerId} />
    </div>
  )
}
