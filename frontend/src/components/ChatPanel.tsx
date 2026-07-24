import { useState, useRef, useEffect } from 'react'
import { Card, Input, Button, Space, Tag, Avatar, message, Modal } from 'antd'
import { SendOutlined, UserOutlined, RobotOutlined, SwapOutlined, ShoppingOutlined } from '@ant-design/icons'
import api from '../utils/api'
import dayjs from 'dayjs'

interface Message {
  id: string
  from: 'customer' | 'ai' | 'agent'
  content: string
  contentZh?: string
  type?: 'text' | 'voice'
  audioUrl?: string
  language?: string
  timestamp: string
  metadata?: any
}

interface Conversation {
  id: string
  customer: {
    id: string
    phoneNumber: string
    name?: string
  }
  messages: Message[]
  internalNotes?: string
  is24HourWindowOpen?: boolean
  canSendFreeMessage?: boolean
  status?: string
  assignedTo?: string
}

export default function ChatPanel({ conversation }: { conversation: Conversation }) {
  const [inputValue, setInputValue] = useState('')
  const [sending, setSending] = useState(false)
  const [notes, setNotes] = useState(conversation.internalNotes || '')
  const [savingNotes, setSavingNotes] = useState(false)
  const [switchingToAI, setSwitchingToAI] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [conversation.messages])

  useEffect(() => {
    setNotes(conversation.internalNotes || '')
  }, [conversation.id, conversation.internalNotes])

  const canSendFreeMessage = conversation.canSendFreeMessage !== false

  const handleSend = async () => {
    if (!canSendFreeMessage) {
      message.warning('24小时窗口已关闭，无法发送自由消息')
      return
    }
    if (!inputValue.trim()) return

    setSending(true)
    try {
      await api.post('/ai/chat', {
        customerId: conversation.customer.id,
        message: inputValue,
        conversationId: conversation.id,
      })
      setInputValue('')
    } catch (error) {
      message.error('发送失败')
    } finally {
      setSending(false)
    }
  }

  const handleSaveNotes = async () => {
    setSavingNotes(true)
    try {
      await api.put(`/inbox/conversations/${conversation.id}/notes`, {
        notes,
      })
      message.success('备注已保存')
    } catch (error) {
      message.error('保存失败')
    } finally {
      setSavingNotes(false)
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

      // 在新窗口打开订单列表（这里简化为显示订单信息）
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

    return (
      <div
        key={msg.id}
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
              }}
            >
              {/* 语音消息 */}
              {msg.type === 'voice' && msg.audioUrl && (
                <div style={{ marginBottom: 8 }}>
                  <audio controls src={msg.audioUrl} style={{ maxWidth: '100%' }} />
                </div>
              )}

              {/* 消息内容 */}
              <div>{msg.content}</div>

              {/* 中文翻译（如果有） */}
              {msg.contentZh && msg.contentZh !== msg.content && (
                <div style={{ marginTop: 8, padding: 8, background: '#fff', borderRadius: 4 }}>
                  <Tag color="blue">中文</Tag>
                  {msg.contentZh}
                </div>
              )}

              {/* 语言标签 */}
              {msg.language && (
                <Tag style={{ marginTop: 8 }} color="geekblue">
                  {msg.language.toUpperCase()}
                </Tag>
              )}
            </div>

            <div style={{ fontSize: 12, color: '#999', marginTop: 4, textAlign: isCustomer ? 'left' : 'right' }}>
              {dayjs(msg.timestamp).format('HH:mm:ss')}
              {isAI && <Tag color="green" style={{ marginLeft: 8 }}>AI</Tag>}
              {isAgent && <Tag color="orange" style={{ marginLeft: 8 }}>真人客服</Tag>}
              {msg.metadata?.confidence && (
                <Tag color={msg.metadata.confidence > 0.7 ? 'green' : 'orange'}>
                  置信度: {(msg.metadata.confidence * 100).toFixed(0)}%
                </Tag>
              )}
            </div>
          </div>
        </Space>
      </div>
    )
  }

  return (
    <Card
      title={`与 ${conversation.customer.name || conversation.customer.phoneNumber} 的对话`}
      style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
      styles={{ body: { flex: 1, overflowY: 'auto', padding: 16 } }}
      extra={
        <Space>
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
        </Space>
      }
    >
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {conversation.messages.map(renderMessage)}
        <div ref={messagesEndRef} />
      </div>

      <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 16 }}>
        {/* 内部备注区域 */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ marginBottom: 8, fontSize: 12, color: '#666' }}>
            内部备注（仅客服可见）
          </div>
          <Input.TextArea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="添加内部备注..."
            rows={2}
            maxLength={5000}
          />
          <Button
            size="small"
            type="link"
            onClick={handleSaveNotes}
            loading={savingNotes}
            style={{ marginTop: 4 }}
          >
            保存备注
          </Button>
        </div>

        {/* 24小时窗口提示 */}
        {conversation.is24HourWindowOpen === false && (
          <div style={{ marginBottom: 12, padding: 8, background: '#fff7e6', borderRadius: 4, fontSize: 12 }}>
            ⚠️ Meta 24小时窗口已关闭，只能发送预设模板消息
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
