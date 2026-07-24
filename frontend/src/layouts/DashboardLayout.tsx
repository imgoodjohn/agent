import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import { Layout, Menu, Avatar, Dropdown, Badge, message, Tag } from 'antd'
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
} from '@ant-design/icons'
import { useAuthStore } from '../store/authStore'
import { useWebSocketStore } from '../store/websocketStore'
import { useEffect, useState } from 'react'

const { Header, Sider, Content } = Layout

export default function DashboardLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, logout, token } = useAuthStore()
  const { socket, connected, connect } = useWebSocketStore()
  const [pendingCount, setPendingCount] = useState(0)

  useEffect(() => {
    if (token && !socket && !connected) {
      connect(token)
    }
  }, [token, socket, connected, connect])

  useEffect(() => {
    if (!socket) return

    socket.on('conversation:needsHuman', () => {
      setPendingCount((prev) => prev + 1)
      message.warning('有会话需要人工接管')
    })

    socket.on('message:new', (data: any) => {
      if (data?.message?.from === 'customer') {
        message.info(`收到新消息：${data.message.content?.slice(0, 30) || ''}`)
      }
    })

    socket.on('conversation:updated', (data: any) => {
      if (data.update.takenOver) {
        setPendingCount((prev) => Math.max(0, prev - 1))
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

        <div
          style={{
            padding: '16px',
            borderTop: '1px solid rgba(255,255,255,0.1)',
            color: 'rgba(255,255,255,0.65)',
            fontSize: 12,
            textAlign: 'center',
          }}
        >
          <div style={{ marginBottom: 8 }}>{user?.email || '未登录'}</div>
          <Tag color={user?.role === 'admin' ? 'blue' : 'green'}>{user?.role === 'admin' ? '管理员' : '客服'}</Tag>
        </div>
      </Sider>

      <Layout>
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
            <Badge count={pendingCount} offset={[10, 0]}>
              <BellOutlined style={{ fontSize: 20, cursor: 'pointer' }} />
            </Badge>
            <span style={{ color: connected ? '#52c41a' : '#ff4d4f' }}>
              {connected ? '● 已连接' : '○ 未连接'}
            </span>
          </div>

          <Dropdown menu={{ items: userMenuItems }} placement="bottomRight">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <Avatar icon={<UserOutlined />} src={user?.avatar} />
              <span>{user?.name || user?.email}</span>
            </div>
          </Dropdown>
        </Header>

        <Content style={{ margin: 16, overflow: 'auto' }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  )
}
