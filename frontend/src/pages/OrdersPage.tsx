import { useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Table, Button, Input, Space, Tag, Modal, message, Card, Select } from 'antd'
import { SearchOutlined, EyeOutlined } from '@ant-design/icons'
import api from '../utils/api'
import type { ColumnsType } from 'antd/es/table'

interface Order {
  id: string
  orderNumber: string
  customer: {
    phoneNumber: string
    name?: string
  }
  items: Array<{
    product: {
      name: string
      price: number
    }
    quantity: number
  }>
  totalAmount: number
  status: 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled'
  shippingAddress?: string
  createdAt: string
}

export default function OrdersPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [detailModalVisible, setDetailModalVisible] = useState(false)
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)

  const loadOrders = async () => {
    setLoading(true)
    try {
      const response = await api.get('/orders', {
        params: {
          search: searchText || undefined,
          status: statusFilter === 'all' ? undefined : statusFilter,
        },
      })
      setOrders(response.data.orders)
    } catch (error) {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadOrders()
  }, [statusFilter])

  // 支持从其他页面跳转并自动打开指定订单详情
  useEffect(() => {
    const state = location.state as { orderId?: string } | null
    if (state?.orderId && orders.length > 0) {
      const order = orders.find((o) => o.id === state.orderId)
      if (order) {
        setSelectedOrder(order)
        setDetailModalVisible(true)
      }
      navigate(location.pathname, { replace: true })
    }
  }, [orders, location.state])

  const handleStatusChange = async (orderId: string, newStatus: string) => {
    try {
      await api.patch(`/orders/${orderId}/status`, { status: newStatus })
      message.success('状态更新成功')
      loadOrders()
    } catch (error) {
      message.error('状态更新失败')
    }
  }

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      pending: 'orange',
      paid: 'blue',
      shipped: 'cyan',
      delivered: 'green',
      cancelled: 'red',
    }
    return colors[status] || 'default'
  }

  const getStatusText = (status: string) => {
    const texts: Record<string, string> = {
      pending: '待支付',
      paid: '已支付',
      shipped: '已发货',
      delivered: '已送达',
      cancelled: '已取消',
    }
    return texts[status] || status
  }

  const columns: ColumnsType<Order> = [
    {
      title: '订单号',
      dataIndex: 'orderNumber',
      key: 'orderNumber',
      width: 180,
    },
    {
      title: '客户',
      key: 'customer',
      width: 150,
      render: (_, record) => (
        <div>
          <div>{record.customer.name || '未命名'}</div>
          <div style={{ fontSize: 12, color: '#999' }}>{record.customer.phoneNumber}</div>
        </div>
      ),
    },
    {
      title: '商品',
      key: 'items',
      render: (_, record) => (
        <div>
          {record.items.slice(0, 2).map((item, index) => (
            <div key={index} style={{ fontSize: 12 }}>
              {item.product.name} x {item.quantity}
            </div>
          ))}
          {record.items.length > 2 && (
            <div style={{ fontSize: 12, color: '#999' }}>等{record.items.length}件商品</div>
          )}
        </div>
      ),
    },
    {
      title: '总金额',
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      width: 120,
      render: (amount: number) => (
        <span style={{ color: '#ff4d4f', fontWeight: 'bold' }}>¥{amount.toFixed(2)}</span>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status: string, record) => (
        <Select
          value={status}
          onChange={(value) => handleStatusChange(record.id, value)}
          style={{ width: 100 }}
        >
          <Select.Option value="pending">
            <Tag color={getStatusColor('pending')}>{getStatusText('pending')}</Tag>
          </Select.Option>
          <Select.Option value="paid">
            <Tag color={getStatusColor('paid')}>{getStatusText('paid')}</Tag>
          </Select.Option>
          <Select.Option value="shipped">
            <Tag color={getStatusColor('shipped')}>{getStatusText('shipped')}</Tag>
          </Select.Option>
          <Select.Option value="delivered">
            <Tag color={getStatusColor('delivered')}>{getStatusText('delivered')}</Tag>
          </Select.Option>
          <Select.Option value="cancelled">
            <Tag color={getStatusColor('cancelled')}>{getStatusText('cancelled')}</Tag>
          </Select.Option>
        </Select>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      render: (date: string) => new Date(date).toLocaleString(),
    },
    {
      title: '操作',
      key: 'action',
      width: 100,
      fixed: 'right',
      render: (_, record) => (
        <Button
          type="link"
          icon={<EyeOutlined />}
          onClick={() => {
            setSelectedOrder(record)
            setDetailModalVisible(true)
          }}
        >
          详情
        </Button>
      ),
    },
  ]

  return (
    <Card>
      <Space style={{ marginBottom: 16 }}>
        <Input
          placeholder="搜索订单（订单号/客户手机号）"
          prefix={<SearchOutlined />}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onPressEnter={loadOrders}
          style={{ width: 300 }}
        />
        <Button type="primary" onClick={loadOrders}>
          搜索
        </Button>
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          style={{ width: 120 }}
        >
          <Select.Option value="all">全部状态</Select.Option>
          <Select.Option value="pending">待支付</Select.Option>
          <Select.Option value="paid">已支付</Select.Option>
          <Select.Option value="shipped">已发货</Select.Option>
          <Select.Option value="delivered">已送达</Select.Option>
          <Select.Option value="cancelled">已取消</Select.Option>
        </Select>
      </Space>

      <Table
        columns={columns}
        dataSource={orders}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 20 }}
        scroll={{ x: 1200 }}
      />

      <Modal
        title="订单详情"
        open={detailModalVisible}
        onCancel={() => {
          setDetailModalVisible(false)
          setSelectedOrder(null)
        }}
        footer={[
          <Button key="close" onClick={() => setDetailModalVisible(false)}>
            关闭
          </Button>,
        ]}
        width={700}
      >
        {selectedOrder && (
          <div>
            <Card size="small" title="订单信息" style={{ marginBottom: 16 }}>
              <p>
                <strong>订单号：</strong>
                {selectedOrder.orderNumber}
              </p>
              <p>
                <strong>状态：</strong>
                <Tag color={getStatusColor(selectedOrder.status)}>
                  {getStatusText(selectedOrder.status)}
                </Tag>
              </p>
              <p>
                <strong>总金额：</strong>
                <span style={{ color: '#ff4d4f', fontWeight: 'bold', fontSize: 18 }}>
                  ¥{selectedOrder.totalAmount.toFixed(2)}
                </span>
              </p>
              <p>
                <strong>创建时间：</strong>
                {new Date(selectedOrder.createdAt).toLocaleString()}
              </p>
            </Card>

            <Card size="small" title="客户信息" style={{ marginBottom: 16 }}>
              <p>
                <strong>姓名：</strong>
                {selectedOrder.customer.name || '未命名'}
              </p>
              <p>
                <strong>手机号：</strong>
                {selectedOrder.customer.phoneNumber}
              </p>
              {selectedOrder.shippingAddress && (
                <p>
                  <strong>收货地址：</strong>
                  {selectedOrder.shippingAddress}
                </p>
              )}
            </Card>

            <Card size="small" title="商品清单">
              <Table
                size="small"
                dataSource={selectedOrder.items}
                pagination={false}
                columns={[
                  {
                    title: '商品名称',
                    dataIndex: ['product', 'name'],
                    key: 'name',
                  },
                  {
                    title: '单价',
                    dataIndex: ['product', 'price'],
                    key: 'price',
                    render: (price: number) => `¥${price.toFixed(2)}`,
                  },
                  {
                    title: '数量',
                    dataIndex: 'quantity',
                    key: 'quantity',
                  },
                  {
                    title: '小计',
                    key: 'subtotal',
                    render: (_, record) => (
                      <strong>¥{(record.product.price * record.quantity).toFixed(2)}</strong>
                    ),
                  },
                ]}
              />
            </Card>
          </div>
        )}
      </Modal>
    </Card>
  )
}
