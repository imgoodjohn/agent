import { useState, useEffect } from 'react'
import { Alert } from 'antd'
import { useWebSocketStore } from '../store/websocketStore'
import api from '../utils/api'

const FAULT_TYPE_MESSAGES: Record<string, string> = {
  meta_global: 'Meta WhatsApp 官方服务全局故障',
  vps_network: 'VPS 网络/链路异常，无法连接 Meta',
  account_rate_limit: '账号被限流，消息暂时无法发送',
  permission_ban: '账号权限封禁，请立即检查',
}

interface HealthStatus {
  status: 'ok' | 'degraded' | 'down'
  faultType?: string | null
  errorMessage?: string | null
  createdAt: string
}

export default function HealthAlertBanner() {
  const [healthStatus, setHealthStatus] = useState<HealthStatus | null>(null)
  const { socket } = useWebSocketStore()

  useEffect(() => {
    api
      .get('/health/whatsapp')
      .then((res) => {
        if (res.data?.status === 'success') {
          setHealthStatus(res.data.data.status)
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!socket) return

    socket.on('whatsapp:health:changed', (data: HealthStatus) => {
      setHealthStatus(data)
    })

    return () => {
      socket.off('whatsapp:health:changed')
    }
  }, [socket])

  if (!healthStatus || healthStatus.status === 'ok') return null

  const faultMessage = healthStatus.faultType
    ? FAULT_TYPE_MESSAGES[healthStatus.faultType] || healthStatus.faultType
    : 'WhatsApp 服务异常'

  return (
    <Alert
      type="error"
      banner
      showIcon
      message={faultMessage}
      description={healthStatus.errorMessage || undefined}
      style={{ borderRadius: 0, zIndex: 100 }}
    />
  )
}
