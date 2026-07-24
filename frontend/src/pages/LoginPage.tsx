import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Form, Input, Button, Card, message } from 'antd'
import { UserOutlined, LockOutlined } from '@ant-design/icons'
import api from '../utils/api'
import { useAuthStore } from '../store/authStore'
import { useWebSocketStore } from '../store/websocketStore'

export default function LoginPage() {
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const setAuth = useAuthStore((state) => state.setAuth)
  const connectWebSocket = useWebSocketStore((state) => state.connect)

  const onFinish = async (values: { email: string; password: string }) => {
    setLoading(true)
    try {
      const response = await api.post('/auth/login', values)
      const { token, user } = response.data

      // 保存认证信息
      setAuth(token, user)

      // 连接 WebSocket
      connectWebSocket(token)

      message.success('登录成功')
      navigate('/inbox', { replace: true })
    } catch (error: any) {
      message.error(error.response?.data?.message || '登录失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      height: '100vh',
      background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'
    }}>
      <Card
        title="WhatsApp AI 客服系统"
        style={{ width: 400 }}
        bordered={false}
      >
        <Form
          name="login"
          onFinish={onFinish}
          autoComplete="off"
          size="large"
        >
          <Form.Item
            name="email"
            rules={[
              { required: true, message: '请输入邮箱' },
              { type: 'email', message: '请输入有效的邮箱' }
            ]}
          >
            <Input prefix={<UserOutlined />} placeholder="邮箱" />
          </Form.Item>

          <Form.Item
            name="password"
            rules={[{ required: true, message: '请输入密码' }]}
          >
            <Input.Password prefix={<LockOutlined />} placeholder="密码" />
          </Form.Item>

          <Form.Item>
            <Button type="primary" htmlType="submit" loading={loading} block>
              登录
            </Button>
          </Form.Item>
        </Form>
        <div style={{ textAlign: 'center' }}>
          没有账号？<Link to="/register">立即注册</Link>
        </div>
      </Card>
    </div>
  )
}
