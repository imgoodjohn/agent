import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import { Layout, Menu, Avatar, Dropdown, Badge, message, Popover, List, Button, Empty, Tag } from 'antd'
import {
  MessageOutlined,
  UserOutlined,
  ShoppingOutlined,
  ShoppingCartOutlined,
  BookOutlined,
  SettingOutlined,
  LogoutOutlined,
  BellOutlined,
  NodeIndexOutlined,
  RobotOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import { useAuthStore } from '../store/authStore'
import { useWebSocketStore } from '../store/websocketStore'
import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import HealthAlertBanner from '../components/HealthAlertBanner'

const { Header, Sider, Content } = Layout

interface NotificationItem {
  id: string
  type: 'needsHuman' | 'newMessage'
  title: string
  description?: string
  link?: string
  createdAt: number
  read: boolean
}

export default function DashboardLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, logout, token } = useAuthStore()
  const { socket, connected, connect } = useWebSocketStore()
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [notifOpen, setNotifOpen] = useState(false)

  const addNotification = (item: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    setNotifications((prev) => [
      { id, ...item, createdAt: Date.now(), read: false },
      ...prev.slice(0, 49),
    ])
  }

  const markAsRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)))
  }

  const clearAll = () => setNotifications([])

  const unreadCount = notifications.filter((n) => !n.read).length

  useEffect(() => {
    if (token && !socket && !connected) {
      connect(token)
    }
  }, [token, socket, connected, connect])

  useEffect(() => {
    if (!socket) return

    socket.on('conversation:needsHuman', (data: any) => {
      const conversationId = data?.conversation?.id || data?.conversationId
      const customerName = data?.conversation?.customer?.name || data?.customerName || ''
      addNotification({
        type: 'needsHuman',
        title: '会话需要人工接管',
        description: customerName,
        link: conversationId ? `/inbox?conversationId=${conversationId}` : '/inbox',
      })
      message.warning('有会话需要人工接管')
    })

    socket.on('message:new', (data: any) => {
      if (data?.message?.from === 'customer') {
        const conversationId = data?.conversationId
        const content = data.message.content?.slice(0, 30) || ''
        addNotification({
          type: 'newMessage',
          title: '收到新消息',
          description: content,
          link: conversationId ? `/inbox?conversationId=${conversationId}` : '/inbox',
        })
        message.info(`收到新消息：${content}`)
      }
    })

    socket.on('conversation:updated', (data: any) => {
      if (data.update?.takenOver) {
        setNotifications((prev) =>
          prev.map((n) =>
            n.link?.includes(data?.conversationId) && n.type === 'needsHuman'
              ? { ...n, read: true }
              : n
          )
        )
      }
    })

    return () => {
      socket.off('conversation:needsHuman')
      socket.off('message:new')
      socket.off('conversation:updated')
    }
  }, [socket])

  const menuItems = [
    { key: '/inbox', icon: <MessageOutlined />, label: '收件箱' },
    { key: '/customers', icon: <UserOutlined />, label: '客户管理' },
    { key: '/products', icon: <ShoppingOutlined />, label: '商品管理' },
    { key: '/orders', icon: <ShoppingCartOutlined />, label: '订单管理' },
    { key: '/knowledge', icon: <BookOutlined />, label: '知识库' },
    { key: '/workflows', icon: <NodeIndexOutlined />, label: '工作流' },
    ...(user?.role === 'admin'
      ? [{ key: '/users', icon: <TeamOutlined />, label: '用户管理' }]
      : []),
    { key: '/settings', icon: <SettingOutlined />, label: '系统设置' },
  ]

  const userMenuItems = [
    { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: logout },
  ]

  return (
    <Layout style={{ height: '100vh' }}>
      <Sider width={220} theme="dark" style={{ display: 'flex', flexDirection: 'column' }}>
        <div
          style={{
            height: 64,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            color: 'white',
            fontSize: 18,
            fontWeight: 'bold',
            borderBottom: '1px solid rgba(255,255,255,0.1)',
          }}
        >
          <RobotOutlined style={{ fontSize: 24 }} />
          <span>AI 客服系统</span>
        </div>

        <Menu
          mode="inline"
          theme="dark"
          selectedKeys={[location.pathname]}
          items={menuItems}
          onClick={({ key }) => navigate(key)}
          style={{ flex: 1, borderRight: 0, marginTop: 8 }}
        />
      </Sider>

      <Layout>
        <HealthAlertBanner />
        <Header
          style={{
            background: '#fff',
            padding: '0 24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            boxShadow: '0 1px 4px rgba(0,21,41,.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <span style={{ color: connected ? '#52c41a' : '#ff4d4f' }}>
              {connected ? '● 已连接' : '○ 未连接'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Popover
              placement="bottomRight"
              trigger="click"
              open={notifOpen}
              onOpenChange={setNotifOpen}
              content={
                <div style={{ width: 320 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontWeight: 'bold' }}>通知</span>
                    <Button size="small" type="link" onClick={clearAll}>清空</Button>
                  </div>
                  {notifications.length > 0 ? (
                    <List
                      size="small"
                      dataSource={notifications}
                      renderItem={(n) => (
                        <List.Item
                          style={{ cursor: 'pointer', opacity: n.read ? 0.6 : 1 }}
                          onClick={() => {
                            markAsRead(n.id)
                            if (n.link) navigate(n.link)
                            setNotifOpen(false)
                          }}
                        >
                          <List.Item.Meta
                            title={
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span>{n.title}</span>
                                {!n.read && <Tag color="red">新</Tag>}
                              </div>
                            }
                            description={
                              <div>
                                {n.description && <div>{n.description}</div>}
                                <div style={{ fontSize: 11, color: '#999' }}>{dayjs(n.createdAt).format('HH:mm:ss')}</div>
                              </div>
                            }
                          />
                        </List.Item>
                      )}
                    />
                  ) : (
                    <Empty description="暂无通知" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </div>
              }
            >
              <Badge count={unreadCount} offset={[10, 0]}>
                <BellOutlined style={{ fontSize: 20, cursor: 'pointer' }} />
              </Badge>
            </Popover>
            <Dropdown menu={{ items: userMenuItems }} placement="bottomRight">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <Avatar icon={<UserOutlined />} src={user?.avatar} />
                <span>{user?.name || user?.email}</span>
              </div>
            </Dropdown>
          </div>
        </Header>

        <Content style={{ margin: 16, overflow: 'auto' }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  )
}
