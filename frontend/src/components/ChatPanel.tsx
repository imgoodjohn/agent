import { useState, useRef, useEffect, useMemo } from 'react'
import { Card, Input, Button, Space, Tag, Avatar, message, Modal, Popover, Image, Slider, Collapse } from 'antd'
import { SendOutlined, UserOutlined, RobotOutlined, SwapOutlined, ShoppingOutlined, GlobalOutlined, SearchOutlined, PlayCircleOutlined, PauseCircleOutlined, BugOutlined, LockOutlined, UnlockOutlined, VerticalAlignBottomOutlined, LinkOutlined } from '@ant-design/icons'
import api from '../utils/api'
import dayjs from 'dayjs'
import { formatLocalTime, formatLocalDate } from '../utils/time'

interface MessagePart {
  type: 'text' | 'voice' | 'image' | 'document'
  content?: string
  contentZh?: string
  confidence?: number
  audioUrl?: string
  imageUrl?: string
  caption?: string
}

interface Message {
  id: string
  from: 'customer' | 'ai' | 'agent'
  content: string
  contentZh?: string
  customerContent?: string
  type?: 'text' | 'voice' | 'image' | 'mixed'
  audioUrl?: string
  audioUrls?: string[]
  imageUrl?: string
  imageUrls?: string[]
  parts?: MessagePart[]
  language?: string
  timestamp: string
  read?: boolean
  metadata?: any
}

const TOOL_NAME_MAP: Record<string, string> = {
  search_products: '商品检索',
  search_knowledge: '知识库检索',
  send_product_image: '发送商品图片',
  get_customer_info: '读取客户信息',
  update_customer_info: '更新客户信息',
  wait_for_customer: '等待客户继续',
  check_order_status: '查询订单状态',
  create_order: '创建订单',
  add_customer_tag: '添加客户标签',
  update_customer_tag: '修改客户标签',
  delete_customer_tag: '删除客户标签',
  list_customer_tags: '列出客户标签',
  create_tag: '创建标签定义',
  list_tags: '列出标签定义',
  list_product_tags: '列出商品标签',
  get_customer_memory: '读取客户记忆',
  update_customer_memory: '更新客户记忆',
}

interface Conversation {
  id: string
  customer: {
    id: string
    phoneNumber: string
    name?: string
  }
  messages: Message[]
  is24HourWindowOpen?: boolean
  canSendFreeMessage?: boolean
  status?: string
  assignedTo?: string
}

export default function ChatPanel({ conversation }: { conversation: Conversation }) {
  const [inputValue, setInputValue] = useState('')
  const [sending, setSending] = useState(false)
  const [switchingToAI, setSwitchingToAI] = useState(false)
  const [takingOver, setTakingOver] = useState(false)
  const [messageSearch, setMessageSearch] = useState('')
  const [expandedMessageIds, setExpandedMessageIds] = useState<Set<string>>(new Set())
  const [debugMode, setDebugMode] = useState(false)
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null)
  const [audioCurrentTime, setAudioCurrentTime] = useState(0)
  const [audioDuration, setAudioDuration] = useState(0)
  const [externalOrderBaseUrl, setExternalOrderBaseUrl] = useState<string | null>(null)

  const getCookie = (name: string): string | null => {
    const match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/([$?*|{}()[\]\\/+^])/g, '\\$1') + '=([^;]*)'))
    return match ? decodeURIComponent(match[1]) : null
  }
  const setCookie = (name: string, value: string, days = 365) => {
    const expires = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toUTCString()
    document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/`
  }

  const [scrollLocked, setScrollLocked] = useState(() => getCookie('chatScrollLocked') === 'true')
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set())
  const [hasNewMessages, setHasNewMessages] = useState(false)
  const prevMessageIdsRef = useRef<Set<string>>(new Set())
  const messageListRef = useRef<HTMLDivElement>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current = null
    }
    setPlayingAudioId(null)
    setAudioCurrentTime(0)
    setAudioDuration(0)
  }

  const playAudio = (id: string, url: string) => {
    stopAudio()
    const a = new Audio(url)
    a.onended = () => setPlayingAudioId(null)
    a.onerror = () => setPlayingAudioId(null)
    a.ontimeupdate = () => setAudioCurrentTime(a.currentTime || 0)
    a.onloadedmetadata = () => setAudioDuration(a.duration || 0)
    a.onpause = () => setPlayingAudioId((prev) => (prev === id ? null : prev))
    a.play().catch(() => setPlayingAudioId(null))
    audioRef.current = a
    setPlayingAudioId(id)
  }

  const toggleAudio = (id: string, url?: string) => {
    if (playingAudioId === id) {
      stopAudio()
    } else if (url) {
      playAudio(id, url)
    }
  }

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [conversation.id])

  useEffect(() => {
    const currentIds = new Set(conversation.messages.map((m) => m.id))
    const newIds = conversation.messages.filter((m) => !prevMessageIdsRef.current.has(m.id)).map((m) => m.id)

    if (newIds.length > 0) {
      setFlashIds((prev) => {
        const next = new Set(prev)
        newIds.forEach((id) => next.add(id))
        return next
      })
      window.setTimeout(() => {
        setFlashIds((prev) => {
          const next = new Set(prev)
          newIds.forEach((id) => next.delete(id))
          return next
        })
      }, 2500)

      if (scrollLocked) {
        setHasNewMessages(true)
      } else {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
      }
    }

    prevMessageIdsRef.current = currentIds
  }, [conversation.messages, scrollLocked])

  useEffect(() => () => stopAudio(), [])

  useEffect(() => {
    api.get('/settings/config').then((res) => {
      const url = res?.integrationConfig?.externalOrderBaseUrl
      if (url) setExternalOrderBaseUrl(url)
    }).catch(() => {})
  }, [])

  const canSendFreeMessage = useMemo(() => {
    const windowMs = 24 * 60 * 60 * 1000
    const msgs = conversation.messages || []
    let lastCustomerTs = 0
    for (const m of msgs) {
      if (m.from === 'customer' && m.timestamp) {
        const ts = new Date(m.timestamp).getTime()
        if (!isNaN(ts) && ts > lastCustomerTs) lastCustomerTs = ts
      }
    }
    const isWindowOpen = lastCustomerTs > 0 && Date.now() - lastCustomerTs < windowMs
    return isWindowOpen || (conversation.canSendFreeMessage ?? false)
  }, [conversation.messages, conversation.canSendFreeMessage])

  const filteredMessages = messageSearch.trim()
    ? conversation.messages.filter(
        (msg) =>
          msg.content?.toLowerCase().includes(messageSearch.toLowerCase()) ||
          msg.contentZh?.toLowerCase().includes(messageSearch.toLowerCase()) ||
          msg.from?.toLowerCase().includes(messageSearch.toLowerCase())
      )
    : conversation.messages

  const handleSend = async () => {
    if (!canSendFreeMessage) {
      message.warning('24小时窗口已关闭，无法发送自由消息')
      return
    }
    if (!inputValue.trim()) return

    setSending(true)
    try {
      await api.post('/messages', {
        conversationId: conversation.id,
        content: inputValue,
        sender: 'agent',
      })
      setInputValue('')
    } catch (error: any) {
      message.error(error?.response?.data?.message || '发送失败')
    } finally {
      setSending(false)
    }
  }

  const handleTakeOver = async () => {
    setTakingOver(true)
    try {
      await api.post(`/inbox/conversations/${conversation.id}/take-over`)
      message.success('已接管会话')
      window.location.reload()
    } catch (error) {
      message.error('接管失败')
    } finally {
      setTakingOver(false)
    }
  }

  const handleSwitchToAI = async () => {
    Modal.confirm({
      title: '切回机器人',
      content: '确定将此会话切换回AI自动接待模式？',
      onOk: async () => {
        setSwitchingToAI(true)
        try {
          await api.post(`/inbox/conversations/${conversation.id}/switch-to-ai`)
          message.success('已切换到AI模式')
          window.location.reload() // 刷新页面更新状态
        } catch (error) {
          message.error('切换失败')
        } finally {
          setSwitchingToAI(false)
        }
      },
    })
  }

  const handleViewOrders = async () => {
    try {
      const response = await api.get(`/inbox/customers/${conversation.customer.id}/orders`)
      const orders = response.data.orders

      if (orders.length === 0) {
        message.info('该客户暂无订单')
        return
      }

      Modal.info({
        title: `${conversation.customer.name || conversation.customer.phoneNumber} 的订单`,
        width: 800,
        content: (
          <div>
            {orders.map((order: any) => (
              <div key={order.id} style={{ marginBottom: 16, padding: 12, border: '1px solid #f0f0f0', borderRadius: 4 }}>
                <div><strong>订单号：</strong>{order.orderNumber}</div>
                <div><strong>金额：</strong>¥{order.totalAmount}</div>
                <div><strong>状态：</strong>{order.status}</div>
                <div><strong>创建时间：</strong>{dayjs(order.createdAt).format('YYYY-MM-DD HH:mm:ss')}</div>
                <div style={{ marginTop: 8 }}>
                  <strong>商品：</strong>
                  {order.items.map((item: any) => (
                    <div key={item.id} style={{ marginLeft: 16 }}>
                      - {item.product.name} x {item.quantity} (¥{item.product.price})
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ),
      })
    } catch (error) {
      message.error('加载订单失败')
    }
  }

  const renderMessage = (msg: Message) => {
    const isCustomer = msg.from === 'customer'
    const isAI = msg.from === 'ai'
    const isAgent = msg.from === 'agent'

    const isExpanded = expandedMessageIds.has(msg.id)
    const isFlashing = flashIds.has(msg.id)
    const toggleExpand = () => {
      const next = new Set(expandedMessageIds)
      if (next.has(msg.id)) next.delete(msg.id)
      else next.add(msg.id)
      setExpandedMessageIds(next)
    }

    const isPlaceholder = (text?: string) => !!text && /^\[.*\]$/.test(text.trim())

    // Normalize message into display parts (legacy parts or whole message)
    const displayParts: MessagePart[] = []
    if (msg.parts && msg.parts.length > 0) {
      displayParts.push(...msg.parts)
    } else {
      const urls: MessagePart[] = []
      if (msg.audioUrls?.length) {
        msg.audioUrls.forEach((url) => urls.push({ type: 'voice', audioUrl: url }))
      } else if (msg.audioUrl) {
        urls.push({ type: 'voice', audioUrl: msg.audioUrl })
      }
      if (msg.imageUrls?.length) {
        msg.imageUrls.forEach((url) => urls.push({ type: 'image', imageUrl: url }))
      } else if (msg.imageUrl) {
        urls.push({ type: 'image', imageUrl: msg.imageUrl })
      }
      const isAgentMsg = msg.from === 'agent'
      const displayContent = isAgentMsg && msg.customerContent ? msg.customerContent : msg.content
      const displayContentZh = isAgentMsg ? msg.content : msg.contentZh
      if (urls.length > 0) {
        urls.forEach((p) => displayParts.push({ ...p, content: displayContent, contentZh: displayContentZh }))
      } else {
        const displayType = msg.type === 'mixed' ? 'text' : (msg.type || 'text')
        displayParts.push({
          type: displayType as 'text' | 'voice' | 'image' | 'document',
          content: displayContent,
          contentZh: displayContentZh,
        })
      }
    }

    return (
      <div
        style={{
          display: 'flex',
          justifyContent: isCustomer ? 'flex-start' : 'flex-end',
          marginBottom: 16,
        }}
      >
        <Space align="start" style={{ flexDirection: isCustomer ? 'row' : 'row-reverse' }}>
          <Avatar
            icon={isCustomer ? <UserOutlined /> : isAI ? <RobotOutlined /> : <UserOutlined />}
            style={{
              background: isCustomer ? '#1890ff' : isAI ? '#52c41a' : '#faad14',
            }}
          />

          <div style={{ maxWidth: 500 }}>
            <div
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: isCustomer ? '#e6f7ff' : isAI ? '#f6ffed' : '#fff7e6',
                wordWrap: 'break-word',
                border: isAgent ? '1px solid #ffd591' : 'none',
                animation: isFlashing ? 'chatFlash 2.5s ease' : undefined,
              }}
            >
              {displayParts.map((part, idx) => {
                const showContent = part.type === 'text' || part.type === 'document' || isExpanded
                const hasTranscription = !!part.content && !isPlaceholder(part.content)
                const audioId = `${msg.id}-${idx}`
                const isPlaying = playingAudioId === audioId

                return (
                  <div key={idx} style={{ marginBottom: 8 }}>
                    {part.type === 'voice' && part.audioUrl && (
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Button
                            type="link"
                            size="small"
                            icon={isPlaying ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                            onClick={() => toggleAudio(audioId, part.audioUrl)}
                            style={{ padding: 0, height: 'auto' }}
                          >
                            {isPlaying ? '播放中...' : '播放语音'}
                          </Button>
                          {part.confidence !== undefined && part.confidence < 0.7 && (
                            <Tag color="orange" style={{ fontSize: 11 }}>
                              识别置信度低: {(part.confidence * 100).toFixed(0)}%
                            </Tag>
                          )}
                          {isPlaying && (
                            <>
                              <div style={{ width: 120, display: 'flex', alignItems: 'center' }}>
                                <Slider
                                  min={0}
                                  max={audioDuration || 1}
                                  step={0.1}
                                  value={audioCurrentTime}
                                  onChange={(v) => {
                                    if (audioRef.current) {
                                      audioRef.current.currentTime = v
                                    }
                                    setAudioCurrentTime(v)
                                  }}
                                  tooltip={{ formatter: (v) => `${(v || 0).toFixed(1)}s` }}
                                />
                              </div>
                              <span style={{ fontSize: 11, color: '#999' }}>
                                {audioCurrentTime.toFixed(1)}s / {audioDuration.toFixed(1)}s
                              </span>
                            </>
                          )}
                        </div>
                        {hasTranscription && (
                          <Button
                            type="link"
                            size="small"
                            onClick={toggleExpand}
                            style={{ padding: 0, height: 'auto', marginTop: 4, display: 'block' }}
                          >
                            {isExpanded ? '收起' : '展开转录'}
                          </Button>
                        )}
                      </div>
                    )}
                    {part.type === 'image' && part.imageUrl && (
                      <div>
                        <Image
                          src={part.imageUrl}
                          alt="图片"
                          width={200}
                          style={{ maxWidth: '100%', borderRadius: 4 }}
                          preview={{ mask: '查看' }}
                        />
                        {part.caption && (
                          <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>{part.caption}</div>
                        )}
                        {hasTranscription && (
                          <Button
                            type="link"
                            size="small"
                            onClick={toggleExpand}
                            style={{ padding: 0, height: 'auto', marginTop: 4, display: 'block' }}
                          >
                            {isExpanded ? '收起' : '展开描述'}
                          </Button>
                        )}
                      </div>
                    )}

                    {showContent && hasTranscription && (
                      <div style={{ marginTop: 4 }}>{part.content}</div>
                    )}

                    {showContent && part.contentZh && part.contentZh !== part.content && !isPlaceholder(part.contentZh) && (
                      <div style={{ textAlign: 'right', marginTop: 4 }}>
                        <Popover
                          content={<div style={{ maxWidth: 300, whiteSpace: 'pre-wrap' }}>{part.contentZh}</div>}
                          title={isAgent ? '源语言' : '中文翻译'}
                          trigger="click"
                        >
                          <Button type="link" size="small" icon={<GlobalOutlined />} style={{ padding: 0, height: 'auto', color: '#52c41a' }}>
                            {isAgent ? '源语言' : '翻译'}
                          </Button>
                        </Popover>
                      </div>
                    )}
                  </div>
                )
              })}

            </div>

            <div style={{ fontSize: 12, color: '#999', marginTop: 4, textAlign: isCustomer ? 'left' : 'right' }}>
              {formatLocalTime(msg.timestamp, { year: undefined, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: undefined })}
              {msg.metadata?.confidence ? (
                <Tag color={msg.metadata.confidence > 0.7 ? 'green' : 'orange'} style={{ marginLeft: 8 }}>
                  置信度: {(msg.metadata.confidence * 100).toFixed(0)}%
                </Tag>
              ) : null}
            </div>
            {debugMode && msg.metadata?.toolCalls?.length > 0 && (
              <div style={{ marginTop: 12, textAlign: 'left' }}>
                <Collapse
                  ghost
                  defaultActiveKey={['0']}
                  items={msg.metadata.toolCalls.map((tc: any, i: number) => {
                    const success = tc.result?.error ? false : tc.result !== undefined
                    const resultStr = JSON.stringify(tc.result, null, 2)
                    const displayResult = resultStr.length > 2000 ? `${resultStr.slice(0, 2000)}...` : resultStr
                    return {
                      key: String(i),
                      label: (
                        <span style={{ fontSize: 12, color: success ? '#52c41a' : '#ff4d4f' }}>
                          <strong>{TOOL_NAME_MAP[tc.name] || tc.name}</strong>
                          {success ? '' : ' (失败)'}
                        </span>
                      ),
                      children: (
                        <Space direction="vertical" style={{ width: '100%' }} size={8}>
                          <div>
                            <div style={{ fontSize: 11, color: '#999', marginBottom: 4 }}>输入</div>
                            <pre style={{ fontSize: 11, margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: '#f6ffed', padding: 8, borderRadius: 4, border: '1px solid #b7eb8f' }}>
                              {JSON.stringify(tc.params, null, 2)}
                            </pre>
                          </div>
                          <div>
                            <div style={{ fontSize: 11, color: '#999', marginBottom: 4 }}>输出</div>
                            <pre style={{ fontSize: 11, margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: '#fff', padding: 8, borderRadius: 4, border: '1px solid #d9d9d9' }}>
                              {displayResult}
                            </pre>
                          </div>
                        </Space>
                      ),
                    }
                  })}
                />
              </div>
            )}
          </div>
        </Space>
      </div>
    )
  }

  return (
    <Card
      title={`与 ${conversation.customer.name || conversation.customer.phoneNumber} 的对话`}
      style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
      styles={{ header: { flexShrink: 0 }, body: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: 0 } }}
      extra={
        <Space>
          {!conversation.assignedTo && (
            <Button
              type="primary"
              icon={<UserOutlined />}
              onClick={handleTakeOver}
              loading={takingOver}
            >
              人工接管
            </Button>
          )}
          {conversation.assignedTo && (
            <Button
              icon={<SwapOutlined />}
              onClick={handleSwitchToAI}
              loading={switchingToAI}
            >
              切回机器人
            </Button>
          )}
          <Button
            icon={<ShoppingOutlined />}
            onClick={handleViewOrders}
          >
            查看订单
          </Button>
          {externalOrderBaseUrl && (
            <Button
              icon={<LinkOutlined />}
              onClick={() => {
                const phone = conversation.customer.phoneNumber
                const url = `${externalOrderBaseUrl.replace(/\/$/, '')}/orders?phone=${encodeURIComponent(phone)}`
                window.open(url, '_blank', 'noopener,noreferrer')
              }}
            >
              外部订单系统
            </Button>
          )}
          <Button
            icon={scrollLocked ? <LockOutlined /> : <UnlockOutlined />}
            type={scrollLocked ? 'primary' : 'default'}
            onClick={() => {
              const next = !scrollLocked
              setScrollLocked(next)
              setCookie('chatScrollLocked', String(next))
            }}
          >
            {scrollLocked ? '滚动已锁定' : '锁定滚动'}
          </Button>
          <Button
            icon={<BugOutlined />}
            type={debugMode ? 'primary' : 'default'}
            onClick={() => setDebugMode(!debugMode)}
          >
            {debugMode ? '关闭调试' : '调试'}
          </Button>
        </Space>
      }
    >
      <div ref={messageListRef} style={{ flex: 1, overflowY: 'auto', padding: 16, position: 'relative' }}>
        <style>{`
          @keyframes chatFlash {
            0% { box-shadow: 0 0 0 0 rgba(24, 144, 255, 0.6); }
            50% { box-shadow: 0 0 0 8px rgba(24, 144, 255, 0); }
            100% { box-shadow: 0 0 0 0 rgba(24, 144, 255, 0); }
          }
        `}</style>
        <Input
          placeholder="搜索当前会话聊天记录"
          prefix={<SearchOutlined />}
          value={messageSearch}
          onChange={(e) => setMessageSearch(e.target.value)}
          style={{ marginBottom: 12 }}
          allowClear
        />
        {filteredMessages.map((msg, idx) => {
          const date = formatLocalDate(msg.timestamp)
          const prevDate = idx > 0 ? formatLocalDate(filteredMessages[idx - 1].timestamp) : null
          return (
            <div key={msg.id}>
              {(!prevDate || prevDate !== date) && (
                <div style={{ textAlign: 'center', margin: '12px 0' }}>
                  <Tag color="default">{date}</Tag>
                </div>
              )}
              {renderMessage(msg)}
            </div>
          )
        })}
        <div ref={messagesEndRef} />
        {hasNewMessages && scrollLocked && (
          <Button
            type="primary"
            shape="round"
            icon={<VerticalAlignBottomOutlined />}
            style={{ position: 'sticky', bottom: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 10 }}
            onClick={() => {
              messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
              setHasNewMessages(false)
            }}
          >
            新消息
          </Button>
        )}
      </div>

      <div style={{ borderTop: '1px solid #f0f0f0', padding: 16, flexShrink: 0 }}>
        {conversation.is24HourWindowOpen === false && (
          <div style={{ marginBottom: 12, padding: 8, background: '#fff7e6', borderRadius: 4, fontSize: 12 }}>
            Meta 24小时窗口已关闭，只能发送预设模板消息
          </div>
        )}

        <Space.Compact style={{ width: '100%' }}>
          <Input
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onPressEnter={handleSend}
            placeholder={canSendFreeMessage ? '输入消息...' : '24小时窗口已关闭，无法发送'}
            disabled={sending || !canSendFreeMessage}
          />
          <Button type="primary" icon={<SendOutlined />} onClick={handleSend} loading={sending} disabled={!canSendFreeMessage}>
            发送
          </Button>
        </Space.Compact>
      </div>
    </Card>
  )
}
