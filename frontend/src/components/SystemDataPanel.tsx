import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, Collapse, Empty, List, Tag, Space, Button, message } from 'antd'
import {
  ShoppingCartOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  NodeIndexOutlined,
  DatabaseOutlined,
  EyeOutlined,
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
  const navigate = useNavigate()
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
                  <div style={{ width: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Space>
                        <span style={{ fontWeight: 'bold' }}>{order.orderNumber}</span>
                        <Tag color={getStatusColor(order.status)}>{order.status}</Tag>
                      </Space>
                      <Button
                        size="small"
                        type="link"
                        icon={<EyeOutlined />}
                        onClick={() => navigate('/orders', { state: { orderId: order.id } })}
                      >
                        查看详情
                      </Button>
                    </div>
                    <div style={{ color: '#ff4d4f', fontWeight: 'bold', marginTop: 4 }}>
                      ¥{Number(order.totalAmount).toFixed(2)}
                    </div>
                    {order.items && order.items.length > 0 && (
                      <div style={{ marginTop: 4 }}>
                        {order.items.map((item: any) => (
                          <div key={item.id || item.product?.id} style={{ fontSize: 12, color: '#666' }}>
                            {item.product?.name || item.name || '商品'} x {item.quantity}
                          </div>
                        ))}
                      </div>
                    )}
                    <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>
                      {dayjs(order.createdAt).format('YYYY-MM-DD HH:mm')}
                    </div>
                  </div>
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
    </Card>
  )
}
