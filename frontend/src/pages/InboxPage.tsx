import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Layout, List, Input, Button, Tag, Space, Avatar, Empty, Spin, message, Select, DatePicker, Tooltip } from 'antd'
import { SearchOutlined, UserOutlined, FilterOutlined } from '@ant-design/icons'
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
  assignee?: {
    name?: string
    email: string
  }
  context?: any
  is24HourWindowOpen?: boolean
  canSendFreeMessage?: boolean
}

export default function InboxPage() {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null)
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<string>('all')
  const [searchText, setSearchText] = useState('')
  const [tagFilter, setTagFilter] = useState<string[]>([])
  const [tagDefs, setTagDefs] = useState<TagDef[]>([])
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [phoneFilter, setPhoneFilter] = useState('')
  const [skuFilter, setSkuFilter] = useState('')
  const [intentFilter, setIntentFilter] = useState('')
  const [timeFilter, setTimeFilter] = useState('')
  const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null]>([null, null])
  const { socket } = useWebSocketStore()
  const [searchParams] = useSearchParams()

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
      message.error('加载标签失败')
    }
  }

  // 加载会话列表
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
    } catch (error) {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  // 全站搜索会话与消息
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
    } catch (error) {
      message.error('搜索失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadTagDefs()
    loadConversations()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, tagFilter])

  const handleSearch = () => {
    loadConversations()
  }

  // WebSocket 监听
  useEffect(() => {
    if (!socket) return

    // 新消息
    socket.on('message:new', ({ conversationId, message }: any) => {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === conversationId
            ? { ...conv, messages: [...conv.messages, message], lastMessageAt: message.timestamp }
            : conv
        )
      )

      // 如果是当前会话，更新选中会话
      if (selectedConversation?.id === conversationId) {
        setSelectedConversation((prev) =>
          prev ? { ...prev, messages: [...prev.messages, message] } : null
        )
      }
    })

    // 待接管通知
    socket.on('conversation:needsHuman', (data: any) => {
      const reasonText: Record<string, string> = {
        low_confidence: '置信度过低',
        complex_issue: '复杂问题',
        complaint: '客户投诉',
        other: '其他原因',
      }
      message.warning(`新会话需要人工接管：${data.customerPhone || data.customerName} - ${reasonText[data.reason] || data.reason}`)
      loadConversations() // 刷新列表
    })

    // 会话更新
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

  // 选中会话时把客户消息标记为已读
  const handleSelectConversation = async (conv: Conversation) => {
    setSelectedConversation(conv)
    try {
      const res = await api.post(`/inbox/conversations/${conv.id}/read`)
      const updated = res.data.conversation
      const merged: Conversation = { ...conv, status: updated.status, messages: updated.messages, context: updated.context }
      setSelectedConversation(merged)
      await loadConversations()
    } catch {
      // 静默失败，不影响查看
    }
  }

  const getReadStatusText = (status: string) => {
    if (status === 'unread') return '未读'
    if (status === 'read' || status === 'processing') return '已读'
    return null
  }

  const getReadStatusTooltip = (status: string) => {
    if (status === 'unread') return '有新的未读客户消息'
    if (status === 'read' || status === 'processing') return '会话已查看'
    return ''
  }

  const getReadStatusColor = (status: string) => {
    if (status === 'unread') return 'red'
    if (status === 'read' || status === 'processing') return 'blue'
    return 'default'
  }

  const getHandlingText = (conv: Conversation) => {
    if (conv.assignedTo) return '人工中'
    if (conv.context?.requiresHuman) return '待接管'
    if (conv.context?.aiHandling) return 'AI接管中'
    return null
  }

  const getHandlingTooltip = (conv: Conversation) => {
    if (conv.assignedTo) return '真人客服已接管，可随时切回 AI'
    if (conv.context?.requiresHuman) return 'AI 无法处理，需要真人客服接管'
    if (conv.context?.aiHandling) return 'AI 自动接管中，可随时切换为真人'
    return ''
  }

  const getHandlingColor = (conv: Conversation) => {
    if (conv.assignedTo) return 'orange'
    if (conv.context?.requiresHuman) return 'red'
    if (conv.context?.aiHandling) return 'green'
    return 'default'
  }

  return (
    <Layout style={{ height: '100%', background: '#fff' }}>
      {/* 左侧：会话列表 */}
      <Sider width={340} theme="light" style={{ borderRight: '1px solid #f0f0f0' }}>
        <div style={{ padding: '8px 12px' }}>
          <Space.Compact style={{ marginBottom: 8, width: '100%' }}>
            <Input
              placeholder="搜索客户/消息内容"
              prefix={<SearchOutlined />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onPressEnter={handleGlobalSearch}
            />
            <Button type="primary" onClick={handleGlobalSearch}>搜索</Button>
          </Space.Compact>
          {advancedOpen && (
            <Space direction="vertical" size="small" style={{ width: '100%', marginBottom: 12 }}>
              <Select
                mode="multiple"
                placeholder="按客户标签筛选"
                value={tagFilter}
                onChange={setTagFilter}
                options={tagDefs.map((t) => ({ label: t.name, value: t.id }))}
                style={{ width: '100%' }}
                allowClear
                showSearch
                optionFilterProp="label"
              />
              <Input
                placeholder="手机号"
                value={phoneFilter}
                onChange={(e) => setPhoneFilter(e.target.value)}
                allowClear
              />
              <Input
                placeholder="SKU"
                value={skuFilter}
                onChange={(e) => setSkuFilter(e.target.value)}
                allowClear
              />
              <Input
                placeholder="意向等级"
                value={intentFilter}
                onChange={(e) => setIntentFilter(e.target.value)}
                allowClear
              />
              <Input
                placeholder="时间区间（如下周一、3天后）"
                value={timeFilter}
                onChange={(e) => setTimeFilter(e.target.value)}
                allowClear
              />
              <DatePicker.RangePicker
                placeholder={['开始时间', '结束时间']}
                value={dateRange}
                onChange={(dates) => setDateRange(dates as [Dayjs | null, Dayjs | null])}
                showTime
                style={{ width: '100%' }}
              />
              <Space>
                <Button onClick={handleSearch}>筛选当前</Button>
                <Button type="primary" onClick={handleGlobalSearch}>全站搜索</Button>
                <Button
                  onClick={() => {
                    setSearchText('')
                    setPhoneFilter('')
                    setSkuFilter('')
                    setIntentFilter('')
                    setTimeFilter('')
                    setTagFilter([])
                    setDateRange([null, null])
                    setFilter('all')
                    loadConversations()
                  }}
                >
                  重置
                </Button>
              </Space>
            </Space>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Space size={4}>
              <Button
                type={filter === 'all' ? 'primary' : 'default'}
                onClick={() => setFilter('all')}
              >
                全部
              </Button>
              <Button
                type={filter === 'unread' ? 'primary' : 'default'}
                onClick={() => setFilter('unread')}
              >
                未读
              </Button>
              <Button
                type={filter === 'processing' ? 'primary' : 'default'}
                onClick={() => setFilter('processing')}
              >
                处理中
              </Button>
            </Space>
            <Button
              icon={<FilterOutlined />}
              type={advancedOpen ? 'primary' : 'default'}
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              高级筛选
            </Button>
          </div>
        </div>

        <Spin spinning={loading}>
          <List
            dataSource={conversations}
            renderItem={(conv) => (
              <List.Item
                key={conv.id}
                style={{
                  padding: '8px 12px',
                  cursor: 'pointer',
                  background: selectedConversation?.id === conv.id ? '#e6f7ff' : 'transparent',
                }}
                onClick={() => handleSelectConversation(conv)}
              >
                <List.Item.Meta
                  avatar={<Avatar icon={<UserOutlined />} />}
                  title={
                    <Space>
                      <span>{conv.customer.name || conv.customer.phoneNumber}</span>
                      {getReadStatusText(conv.status) && (
                        <Tooltip title={getReadStatusTooltip(conv.status)}>
                          <Tag color={getReadStatusColor(conv.status)}>{getReadStatusText(conv.status)}</Tag>
                        </Tooltip>
                      )}
                      {getHandlingText(conv) && (
                        <Tooltip title={getHandlingTooltip(conv)}>
                          <Tag color={getHandlingColor(conv)}>{getHandlingText(conv)}</Tag>
                        </Tooltip>
                      )}
                      {conv.is24HourWindowOpen === false && (
                        <Tag color="orange" style={{ fontSize: 11 }}>
                          24h窗口已关闭
                        </Tag>
                      )}
                    </Space>
                  }
                  description={
                    <div>
                      <div>{conv.messages[conv.messages.length - 1]?.content?.slice(0, 30) || '暂无消息'}</div>
                      {conv.customer.tags && conv.customer.tags.length > 0 && (
                        <div style={{ marginTop: 4 }}>
                          <CustomerTags tags={conv.customer.tags} size="small" />
                        </div>
                      )}
                      <small>{formatLocalTime(conv.lastMessageAt ?? conv.createdAt)}</small>
                    </div>
                  }
                />
              </List.Item>
            )}
          />
        </Spin>
      </Sider>

      {/* 中间：聊天面板 */}
      <Content>
        {selectedConversation ? (
          <ChatPanel conversation={selectedConversation} />
        ) : (
          <Empty description="请选择一个会话" style={{ marginTop: 100 }} />
        )}
      </Content>

      {/* 右侧：客户信息 */}
      {selectedConversation && (
        <Sider width={340} theme="light" style={{ borderLeft: '1px solid #f0f0f0' }}>
          <CustomerInfo
            customerId={selectedConversation.customer.id}
            sessionSkus={selectedConversation.context?.sessionSkus}
          />
        </Sider>
      )}
    </Layout>
  )
}
