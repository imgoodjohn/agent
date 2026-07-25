import { useEffect, useState } from 'react'
import { Popover, Button, List, Avatar, Spin, Empty, Tag, Space } from 'antd'
import { MessageOutlined, UserOutlined, RobotOutlined, CustomerServiceOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'

interface Message {
  id: string
  from: 'customer' | 'ai' | 'agent'
  content: string
  contentZh?: string
  timestamp: string
}

interface Conversation {
  id: string
  customer: { id: string; phoneNumber: string; name?: string }
  messages: Message[]
}

export default function ConversationPopover({ conversationId, children }: { conversationId: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [conversation, setConversation] = useState<Conversation | null>(null)

  const load = async () => {
    if (!open) return
    setLoading(true)
    try {
      const res = await api.get(`/conversations/${conversationId}`)
      setConversation(res.data.data?.conversation || null)
    } catch {
      setConversation(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [open, conversationId])

  const content = (
    <div style={{ width: 360, maxHeight: 360, overflowY: 'auto' }}>
      {loading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
      {!loading && !conversation && <Empty description="无法加载会话" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
      {!loading && conversation && (
        <List
          size="small"
          dataSource={conversation.messages.slice(-20)}
          renderItem={(msg) => {
            const isCustomer = msg.from === 'customer'
            const isAI = msg.from === 'ai'
            const icon = isCustomer ? <UserOutlined /> : isAI ? <RobotOutlined /> : <CustomerServiceOutlined />
            const color = isCustomer ? '#e6f7ff' : isAI ? '#f6ffed' : '#fff7e6'
            return (
              <List.Item style={{ padding: '8px 0' }}>
                <List.Item.Meta
                  avatar={<Avatar size="small" icon={icon} style={{ background: isCustomer ? '#1890ff' : isAI ? '#52c41a' : '#faad14' }} />}
                  title={
                    <Space size={8}>
                      <span>{isCustomer ? conversation.customer?.name || conversation.customer?.phoneNumber : isAI ? 'AI' : '客服'}</span>
                      <span style={{ fontSize: 12, color: '#999' }}>{dayjs(msg.timestamp).format('MM-DD HH:mm')}</span>
                    </Space>
                  }
                  description={
                    <div style={{ background: color, padding: '6px 10px', borderRadius: 6, marginTop: 4 }}>
                      <div>{msg.content}</div>
                      {msg.contentZh && msg.contentZh !== msg.content && (
                        <div style={{ marginTop: 4, padding: 4, background: '#fff', borderRadius: 4, fontSize: 12 }}>
                          <Tag color="blue">中文</Tag>
                          {msg.contentZh}
                        </div>
                      )}
                    </div>
                  }
                />
              </List.Item>
            )
          }}
        />
      )}
    </div>
  )

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="right"
      overlayStyle={{ maxWidth: '90vw' }}
      content={content}
    >
      {children || (
        <Button type="link" size="small" icon={<MessageOutlined />} style={{ padding: 0, height: 'auto' }}>
          {conversationId}
        </Button>
      )}
    </Popover>
  )
}
