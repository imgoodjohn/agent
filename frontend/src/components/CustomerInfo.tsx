import { Card, Descriptions, Tag, Space, Divider, List, Empty } from 'antd'
import { PhoneOutlined, MailOutlined, TagOutlined, ShoppingCartOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

interface Order {
  id: string
  orderNumber: string
  totalAmount: number
  status: string
  createdAt: string
}

interface Conversation {
  id: string
  customer: {
    id?: string
    phoneNumber: string
    name?: string
    email?: string
    tags?: string[]
    createdAt?: string
  }
  orders?: Order[]
}

export default function CustomerInfo({ conversation }: { conversation: Conversation }) {
  const { customer, orders = [] } = conversation

  const getOrderStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      pending: 'orange',
      paid: 'blue',
      shipped: 'cyan',
      delivered: 'green',
      cancelled: 'red',
    }
    return colors[status] || 'default'
  }

  return (
    <div style={{ padding: 16, height: '100%', overflowY: 'auto' }}>
      <Card title="客户信息" size="small" style={{ marginBottom: 16 }}>
        <Descriptions column={1} size="small">
          <Descriptions.Item label={<><PhoneOutlined /> 手机号</>}>
            {customer.phoneNumber}
          </Descriptions.Item>
          {customer.name && (
            <Descriptions.Item label="姓名">
              {customer.name}
            </Descriptions.Item>
          )}
          {customer.email && (
            <Descriptions.Item label={<><MailOutlined /> 邮箱</>}>
              {customer.email}
            </Descriptions.Item>
          )}
          {customer.createdAt && (
            <Descriptions.Item label="注册时间">
              {dayjs(customer.createdAt).format('YYYY-MM-DD HH:mm')}
            </Descriptions.Item>
          )}
        </Descriptions>

        {customer.tags && customer.tags.length > 0 && (
          <>
            <Divider style={{ margin: '12px 0' }} />
            <div>
              <TagOutlined style={{ marginRight: 8 }} />
              <Space size={[0, 8]} wrap>
                {customer.tags.map((tag) => (
                  <Tag key={tag} color="blue">
                    {tag}
                  </Tag>
                ))}
              </Space>
            </div>
          </>
        )}
      </Card>

      <Card
        title={
          <Space>
            <ShoppingCartOutlined />
            历史订单
          </Space>
        }
        size="small"
      >
        {orders.length > 0 ? (
          <List
            size="small"
            dataSource={orders}
            renderItem={(order) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <Space>
                      <span>{order.orderNumber}</span>
                      <Tag color={getOrderStatusColor(order.status)}>
                        {order.status}
                      </Tag>
                    </Space>
                  }
                  description={
                    <div>
                      <div style={{ color: '#ff4d4f', fontWeight: 'bold' }}>
                        ¥{order.totalAmount.toFixed(2)}
                      </div>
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
      </Card>
    </div>
  )
}
