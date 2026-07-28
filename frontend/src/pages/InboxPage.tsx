import { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Layout,
  List,
  Input,
  Button,
  Tag,
  Space,
  Avatar,
  Empty,
  Spin,
  message,
  Select,
  DatePicker,
  Tooltip,
  Segmented,
  Badge,
  Popover,
} from 'antd'
import { SearchOutlined, UserOutlined, CalendarOutlined, CloseCircleFilled } from '@ant-design/icons'
import type { Dayjs } from 'dayjs'
import api from '../utils/api'
import { formatLocalTime } from '../utils/time'
import { useWebSocketStore } from '../store/websocketStore'
import ChatPanel from '../components/ChatPanel'
import CustomerInfo from '../components/CustomerInfo'
import CustomerTags from '../components/CustomerTags'

const { Sider, Content } = Layout

interface TagDef {
  id: string
  name: string
  color?: string | null
}

interface Conversation {
  id: string
  status: 'unread' | 'read' | 'processing'
  priority: number
  lastMessageAt: string | null
  lastCustomerMessageAt?: string
  createdAt?: string
  messages: any[]
  customer: {
    id: string
    phoneNumber: string
    name?: string
    tags?: string[]
  }
  assignedTo?: string
  assignee?: { name?: string; email: string }
  context?: any
  is24HourWindowOpen?: boolean
  canSendFreeMessage?: boolean
}

const STATUS_OPTIONS = [
  { label: '全部', value: 'all' },
  { label: <Badge dot color="red">未读</Badge>, value: 'unread' },
  { label: '处理中', value: 'processing' },
]

const INTENT_OPTIONS = [
  { label: '全部意向', value: '' },
  { label: '高意向', value: 'hot_lead' },
  { label: '待付款', value: 'payment' },
  { label: '咨询中', value: 'general_inquiry' },
  { label: '已流失', value: 'lost_customer' },
]

export default function InboxPage() {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null)
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<string>('all')
  const [searchText, setSearchText] = useState('')
  const [tagFilter, setTagFilter] = useState<string[]>([])
  const [tagDefs, setTagDefs] = useState<TagDef[]>([])
  const [intentFilter, setIntentFilter] = useState('')
  const [phoneFilter, setPhoneFilter] = useState('')
  const [skuFilter, setSkuFilter] = useState('')
  const [timeFilter, setTimeFilter] = useState('')
  const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null]>([null, null])
  const [datePopOpen, setDatePopOpen] = useState(false)
  const { socket } = useWebSocketStore()
  const [searchParams] = useSearchParams()

  // 是否有任何次级筛选激活
  const hasSecondaryFilter =
    intentFilter || phoneFilter || skuFilter || timeFilter || dateRange[0] || dateRange[1]

  useEffect(() => {
    const convId = searchParams.get('conversationId')
    if (convId && conversations.length > 0) {
      const conv = conversations.find((c) => c.id === convId)
      if (conv) setSelectedConversation(conv)
    }
  }, [searchParams, conversations])

  const loadTagDefs = async () => {
    try {
      const res = await api.get('/tags')
      setTagDefs(res.data.tags || [])
    } catch {
      /* silent */
    }
  }

  const loadConversations = async () => {
    setLoading(true)
    try {
      const [startDate, endDate] = dateRange
      const response = await api.get('/inbox/conversations', {
        params: {
          status: filter === 'all' ? undefined : filter,
          search: searchText || undefined,
          tags: tagFilter.length ? tagFilter.join(',') : undefined,
          phone: phoneFilter || undefined,
          sku: skuFilter || undefined,
          intent: intentFilter || undefined,
          time: timeFilter || undefined,
          startDate: startDate ? startDate.toISOString() : undefined,
          endDate: endDate ? endDate.toISOString() : undefined,
        },
      })
      setConversations(response.data.conversations)
    } catch {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  const handleGlobalSearch = async () => {
    setLoading(true)
    try {
      const [startDate, endDate] = dateRange
      const response = await api.get('/inbox/search', {
        params: {
          q: searchText || undefined,
          phone: phoneFilter || undefined,
          sku: skuFilter || undefined,
          intent: intentFilter || undefined,
          time: timeFilter || undefined,
          tags: tagFilter.length ? tagFilter.join(',') : undefined,
          status: filter === 'all' ? undefined : filter,
          startDate: startDate ? startDate.toISOString() : undefined,
          endDate: endDate ? endDate.toISOString() : undefined,
        },
      })
      setConversations(response.data.conversations)
    } catch {
      message.error('搜索失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadTagDefs()
    loadConversations()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, tagFilter, intentFilter])

  const handleResetAll = () => {
    setSearchText('')
    setPhoneFilter('')
    setSkuFilter('')
    setIntentFilter('')
    setTimeFilter('')
    setTagFilter([])
    setDateRange([null, null])
    setFilter('all')
  }

  useEffect(() => {
    if (!searchText && !phoneFilter && !skuFilter && !timeFilter && !dateRange[0]) {
      loadConversations()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText, phoneFilter, skuFilter, timeFilter])

  // WebSocket 监听
  useEffect(() => {
    if (!socket) return
    socket.on('message:new', ({ conversationId, message: msg }: any) => {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === conversationId
            ? { ...conv, messages: [...conv.messages, msg], lastMessageAt: msg.timestamp }
            : conv
        )
      )
      if (selectedConversation?.id === conversationId) {
        setSelectedConversation((prev) =>
          prev ? { ...prev, messages: [...prev.messages, msg] } : null
        )
      }
    })
    socket.on('conversation:needsHuman', (data: any) => {
      const reasonText: Record<string, string> = {
        low_confidence: '置信度过低',
        complex_issue: '复杂问题',
        complaint: '客户投诉',
        other: '其他原因',
      }
      message.warning(
        `新会话需要人工接管：${data.customerPhone || data.customerName} - ${reasonText[data.reason] || data.reason}`
      )
      loadConversations()
    })
    socket.on('conversation:updated', ({ update }: any) => {
      if (update.takenOver && update.agentName) {
        message.info(`会话已被 ${update.agentName} 接管`)
      }
      loadConversations()
      if (selectedConversation && update && selectedConversation.id === update.conversationId) {
        setSelectedConversation((prev) =>
          prev ? { ...prev, status: update.status || prev.status, context: { ...prev.context, ...update } } : null
        )
      }
    })
    return () => {
      socket.off('message:new')
      socket.off('conversation:needsHuman')
      socket.off('conversation:updated')
    }
  }, [socket, selectedConversation])

  const handleSelectConversation = async (conv: Conversation) => {
    setSelectedConversation(conv)
    try {
      const res = await api.post(`/inbox/conversations/${conv.id}/read`)
      const updated = res.data.conversation
      const merged: Conversation = {
        ...conv,
        status: updated.status,
        messages: updated.messages,
        context: updated.context,
      }
      setSelectedConversation(merged)
      await loadConversations()
    } catch {
      /* silent */
    }
  }

  const toggleTag = (id: string) => {
    setTagFilter((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    )
  }

  const getStatusBadge = (conv: Conversation) => {
    if (conv.context?.requiresHuman) return { text: '待接管', color: 'red' }
    if (conv.assignedTo) return { text: '人工中', color: 'orange' }
    if (conv.context?.aiHandling) return { text: 'AI中', color: 'green' }
    if (conv.status === 'unread') return { text: '未读', color: 'blue' }
    return null
  }

  // ── 日期区间 popover ──
  const datePopContent = (
    <div style={{ width: 320 }}>
      <DatePicker.RangePicker
        placeholder={['开始时间', '结束时间']}
        value={dateRange}
        onChange={(d) => setDateRange(d as [Dayjs | null, Dayjs | null])}
        showTime
        style={{ width: '100%' }}
      />
      <div style={{ marginTop: 8, textAlign: 'right' }}>
        <Space>
          <Button
            size="small"
            onClick={() => { setDateRange([null, null]); setDatePopOpen(false) }}
          >
            清除
          </Button>
          <Button
            size="small"
            type="primary"
            onClick={() => { setDatePopOpen(false); loadConversations() }}
          >
            应用
          </Button>
        </Space>
      </div>
    </div>
  )

  return (
    <Layout style={{ height: '100%', background: '#fff' }}>
      {/* ══ 左侧：会话列表 ══ */}
      <Sider width={320} theme="light" style={{ borderRight: '1px solid #f0f0f0', display: 'flex', flexDirection: 'column' }}>

        {/* ── 搜索行 ── */}
        <div style={{ padding: '10px 10px 0' }}>
          <Space.Compact style={{ width: '100%', marginBottom: 8 }}>
            <Input
              placeholder="搜索客户 / 消息内容"
              prefix={<SearchOutlined style={{ color: '#bfbfbf' }} />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onPressEnter={handleGlobalSearch}
              allowClear
            />
            <Button type="primary" onClick={handleGlobalSearch}>搜索</Button>
          </Space.Compact>

          {/* ── 状态 + 意向 行 ── */}
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
            <Segmented
              size="small"
              value={filter}
              onChange={(v) => setFilter(v as string)}
              options={[
                { label: '全部', value: 'all' },
                { label: '未读', value: 'unread' },
                { label: '处理中', value: 'processing' },
              ]}
              style={{ flex: 1 }}
            />
            <Select
              size="small"
              value={intentFilter || undefined}
              placeholder="意向"
              onChange={(v) => setIntentFilter(v || '')}
              allowClear
              onClear={() => setIntentFilter('')}
              style={{ width: 88 }}
              options={[
                { label: '高意向', value: 'hot_lead' },
                { label: '待付款', value: 'payment' },
                { label: '咨询中', value: 'general_inquiry' },
                { label: '已流失', value: 'lost_customer' },
              ]}
            />
          </div>

          {/* ── 标签芯片行（常驻）── */}
          {tagDefs.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 4,
                marginBottom: 8,
                maxHeight: 72,
                overflowY: 'auto',
              }}
            >
              {tagDefs.map((t) => {
                const active = tagFilter.includes(t.id)
                return (
                  <Tag
                    key={t.id}
                    color={active ? (t.color || 'blue') : undefined}
                    style={{
                      cursor: 'pointer',
                      margin: 0,
                      fontSize: 12,
                      opacity: tagFilter.length > 0 && !active ? 0.45 : 1,
                      border: active ? undefined : '1px dashed #d9d9d9',
                      background: active ? undefined : '#fafafa',
                    }}
                    onClick={() => toggleTag(t.id)}
                  >
                    {t.name}
                  </Tag>
                )
              })}
              {tagFilter.length > 0 && (
                <Tag
                  color="default"
                  style={{ cursor: 'pointer', margin: 0, fontSize: 12 }}
                  onClick={() => setTagFilter([])}
                >
                  清除筛选 ×
                </Tag>
              )}
            </div>
          )}

          {/* ── 次级筛选：手机号 / SKU / 时间 / 日期 ── */}
          <div style={{ display: 'flex', gap: 4, marginBottom: 6, flexWrap: 'wrap' }}>
            <Input
              size="small"
              placeholder="手机号"
              value={phoneFilter}
              onChange={(e) => setPhoneFilter(e.target.value)}
              allowClear
              style={{ flex: 1, minWidth: 72 }}
            />
            <Input
              size="small"
              placeholder="SKU"
              value={skuFilter}
              onChange={(e) => setSkuFilter(e.target.value)}
              allowClear
              style={{ flex: 1, minWidth: 60 }}
            />
            <Popover
              open={datePopOpen}
              onOpenChange={setDatePopOpen}
              content={datePopContent}
              trigger="click"
              title="时间范围"
            >
              <Tooltip title={dateRange[0] ? `${dateRange[0]?.format('MM/DD')} - ${dateRange[1]?.format('MM/DD') || '?'}` : '日期范围'}>
                <Button
                  size="small"
                  icon={<CalendarOutlined />}
                  type={dateRange[0] ? 'primary' : 'default'}
                />
              </Tooltip>
            </Popover>
            {hasSecondaryFilter && (
              <Tooltip title="清除所有筛选">
                <Button size="small" icon={<CloseCircleFilled style={{ color: '#ff4d4f' }} />} onClick={handleResetAll} />
              </Tooltip>
            )}
          </div>
        </div>

        {/* ── 会话列表 ── */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          <Spin spinning={loading}>
            <List
              dataSource={conversations}
              locale={{ emptyText: <Empty description="无匹配会话" style={{ margin: '24px 0' }} /> }}
              renderItem={(conv) => {
                const badge = getStatusBadge(conv)
                const lastMsg = conv.messages[conv.messages.length - 1]
                const preview = lastMsg?.content?.slice(0, 32) || '暂无消息'
                const customerTags = (conv.customer.tags || []).filter(
                  (t) => !t.startsWith('intent:') && !['hot_lead', 'payment', 'general_inquiry', 'lost_customer'].includes(t)
                )
                return (
                  <List.Item
                    key={conv.id}
                    style={{
                      padding: '8px 12px',
                      cursor: 'pointer',
                      background: selectedConversation?.id === conv.id ? '#e6f4ff' : 'transparent',
                      borderBottom: '1px solid #f5f5f5',
                      alignItems: 'flex-start',
                    }}
                    onClick={() => handleSelectConversation(conv)}
                  >
                    <Avatar
                      icon={<UserOutlined />}
                      size={34}
                      style={{ marginRight: 10, flexShrink: 0, marginTop: 2 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {/* 行1: 姓名 + 状态徽标 + 时间 */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                        <Space size={4} style={{ minWidth: 0, flex: 1 }}>
                          <span style={{ fontWeight: 500, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {conv.customer.name || conv.customer.phoneNumber}
                          </span>
                          {badge && (
                            <Tag color={badge.color} style={{ fontSize: 11, padding: '0 4px', margin: 0 }}>
                              {badge.text}
                            </Tag>
                          )}
                          {conv.is24HourWindowOpen === false && (
                            <Tag color="orange" style={{ fontSize: 11, padding: '0 4px', margin: 0 }}>窗口关</Tag>
                          )}
                        </Space>
                        <span style={{ fontSize: 11, color: '#8c8c8c', whiteSpace: 'nowrap', marginLeft: 6 }}>
                          {formatLocalTime(conv.lastMessageAt ?? conv.createdAt, {
                            year: undefined,
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            timeZoneName: undefined,
                          })}
                        </span>
                      </div>
                      {/* 行2: 消息预览 */}
                      <div style={{ fontSize: 12, color: '#8c8c8c', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginBottom: customerTags.length > 0 ? 4 : 0 }}>
                        {preview}
                      </div>
                      {/* 行3: 标签（仅非意向标签）*/}
                      {customerTags.length > 0 && (
                        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                          <CustomerTags tags={customerTags} size="small" />
                        </div>
                      )}
                    </div>
                  </List.Item>
                )
              }}
            />
          </Spin>
        </div>
      </Sider>

      {/* ══ 中间：聊天面板 ══ */}
      <Content>
        {selectedConversation ? (
          <ChatPanel conversation={selectedConversation} />
        ) : (
          <Empty description="请选择一个会话" style={{ marginTop: 120 }} />
        )}
      </Content>

      {/* ══ 右侧：客户信息 ══ */}
      {selectedConversation && (
        <Sider
          width={300}
          theme="light"
          style={{ borderLeft: '1px solid #f0f0f0', overflowY: 'auto' }}
        >
          <CustomerInfo
            customerId={selectedConversation.customer.id}
            sessionSkus={selectedConversation.context?.sessionSkus}
          />
        </Sider>
      )}
    </Layout>
  )
}
