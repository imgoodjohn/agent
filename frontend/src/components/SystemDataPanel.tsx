import { useState, useEffect } from 'react'
import { Card, Collapse, Empty, List, Tag, Space, message, Tabs } from 'antd'
import {
  MessageOutlined,
  ShoppingCartOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  NodeIndexOutlined,
  DatabaseOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'

interface SystemData {
  customer?: any
  conversations?: any[]
  orders?: any[]
  memories?: any[]
  scheduledMessages?: any[]
  followUpLogs?: any[]
  workflowRules?: any[]
}

export default function SystemDataPanel({ customerId }: { customerId: string }) {
  const [data, setData] = useState<SystemData>({})
  const [loading, setLoading] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get(`/customers/${customerId}/system-data`)
      setData(res.data)
    } catch {
      message.error('加载系统数据失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [customerId])

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      unread: 'red',
      read: 'blue',
      processing: 'orange',
      resolved: 'green',
      closed: 'default',
      pending: 'orange',
      paid: 'blue',
      shipped: 'cyan',
      delivered: 'green',
      cancelled: 'red',
    }
    return colors[status] || 'default'
  }

  const conversation = data.conversations?.[0]
  const messages = ((conversation?.messages as any[]) || []).slice().reverse()

  const historyTab = (
    <Card size="small" bordered={false}>
      {messages.length > 0 ? (
        <List
          size="small"
          dataSource={messages}
          renderItem={(msg: any) => (
            <List.Item>
              <List.Item.Meta
                title={
                  <Space>
                    <Tag color={msg.from === 'customer' ? 'blue' : 'green'}>
                      {msg.from === 'customer' ? '客户' : msg.from === 'agent' ? '客服' : 'AI'}
                    </Tag>
                    <span style={{ fontSize: 12, color: '#999' }}>
                      {dayjs(msg.timestamp).format('MM-DD HH:mm')}
                    </span>
                  </Space>
                }
                description={msg.content || msg.contentZh || '[无内容]'}
              />
            </List.Item>
          )}
        />
      ) : (
        <Empty description="暂无会话消息" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      )}
    </Card>
  )

  const systemTab = (
    <Collapse defaultActiveKey={['orders']} ghost size="small">
      <Collapse.Panel
        header={
          <Space>
            <ShoppingCartOutlined />
            历史订单
          </Space>
        }
        key="orders"
      >
        {data.orders && data.orders.length > 0 ? (
          <List
            size="small"
            dataSource={data.orders}
            renderItem={(order: any) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <Space>
                      <span>{order.orderNumber}</span>
                      <Tag color={getStatusColor(order.status)}>{order.status}</Tag>
                    </Space>
                  }
                  description={
                    <div>
                      <div style={{ color: '#ff4d4f', fontWeight: 'bold' }}>
                        ¥{Number(order.totalAmount).toFixed(2)}
                      </div>
                      {order.items && order.items.length > 0 && (
                        <div style={{ fontSize: 12, color: '#666' }}>
                          {order.items
                            .map((item: any) => `${item.product?.name || item.name || '商品'} x${item.quantity}`)
                            .join(', ')}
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
      </Collapse.Panel>

      <Collapse.Panel
        header={
          <Space>
            <ClockCircleOutlined />
            延时消息
          </Space>
        }
        key="scheduled"
      >
        {data.scheduledMessages && data.scheduledMessages.length > 0 ? (
          <List
            size="small"
            dataSource={data.scheduledMessages}
            renderItem={(msg: any) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <Space>
                      <span>{msg.content?.slice(0, 30)}</span>
                      {msg.sent ? <Tag color="green">已发送</Tag> : <Tag color="orange">待发送</Tag>}
                    </Space>
                  }
                  description={
                    <div style={{ fontSize: 12, color: '#999' }}>
                      计划 {dayjs(msg.scheduledAt).format('MM-DD HH:mm')}
                      {msg.sentAt && ` / 实际 ${dayjs(msg.sentAt).format('MM-DD HH:mm')}`}
                    </div>
                  }
                />
              </List.Item>
            )}
          />
        ) : (
          <Empty description="暂无延时消息" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )}
      </Collapse.Panel>

      <Collapse.Panel
        header={
          <Space>
            <FileTextOutlined />
            跟进日志
          </Space>
        }
        key="followUps"
      >
        {data.followUpLogs && data.followUpLogs.length > 0 ? (
          <List
            size="small"
            dataSource={data.followUpLogs}
            renderItem={(log: any) => (
              <List.Item>
                <List.Item.Meta
                  title={<Tag>{log.trigger}</Tag>}
                  description={dayjs(log.sentAt).format('YYYY-MM-DD HH:mm')}
                />
              </List.Item>
            )}
          />
        ) : (
          <Empty description="暂无跟进日志" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )}
      </Collapse.Panel>

      <Collapse.Panel
        header={
          <Space>
            <NodeIndexOutlined />
            匹配的工作流规则
          </Space>
        }
        key="rules"
      >
        {data.workflowRules && data.workflowRules.length > 0 ? (
          <List
            size="small"
            dataSource={data.workflowRules}
            renderItem={(rule: any) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <Space>
                      <span>{rule.name}</span>
                      <Tag color={rule.isActive ? 'green' : 'default'}>{rule.isActive ? '启用' : '禁用'}</Tag>
                    </Space>
                  }
                  description={
                    <div style={{ fontSize: 12, color: '#666' }}>
                      触发：{rule.trigger} → 动作：{rule.action}
                      {rule.delayMinutes > 0 && `（延迟 ${rule.delayMinutes} 分钟）`}
                    </div>
                  }
                />
              </List.Item>
            )}
          />
        ) : (
          <Empty description="暂无规则" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )}
      </Collapse.Panel>
    </Collapse>
  )

  return (
    <Card
      title={
        <Space>
          <DatabaseOutlined />
          系统数据
        </Space>
      }
      size="small"
      loading={loading}
    >
      <Tabs
        defaultActiveKey="history"
        items={[
          {
            key: 'history',
            label: (
              <Space>
                <MessageOutlined />
                会话历史
              </Space>
            ),
            children: historyTab,
          },
          {
            key: 'system',
            label: (
              <Space>
                <DatabaseOutlined />
                系统数据
              </Space>
            ),
            children: systemTab,
          },
        ]}
      />
    </Card>
  )
}
