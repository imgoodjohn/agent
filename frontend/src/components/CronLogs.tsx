import { useState, useEffect } from 'react'
import { Card, Table, Tabs } from 'antd'
import api from '../utils/api'

type LogType = 'follow-up-logs' | 'scheduled-messages' | 'lead-exports'

interface LogEntry {
  id: string
  [key: string]: any
}

export default function CronLogs() {
  const [activeKey, setActiveKey] = useState<LogType>('follow-up-logs')
  const [data, setData] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(false)

  const load = async (type: LogType) => {
    setLoading(true)
    try {
      const res = await api.get(`/cron/${type}`)
      const key = type === 'lead-exports' ? 'exports' : type === 'scheduled-messages' ? 'messages' : 'logs'
      setData(res.data[key] || [])
    } catch (error) {
      console.error(error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load(activeKey)
  }, [activeKey])

  const columns: Record<LogType, any[]> = {
    'follow-up-logs': [
      { title: 'ID', dataIndex: 'id' },
      { title: '触发器', dataIndex: 'trigger' },
      { title: '手机号', dataIndex: ['customer', 'phoneNumber'] },
      { title: '发送时间', dataIndex: 'sentAt' },
    ],
    'scheduled-messages': [
      { title: 'ID', dataIndex: 'id' },
      { title: '手机号', dataIndex: ['customer', 'phoneNumber'] },
      { title: '内容', dataIndex: 'content' },
      { title: '模板', dataIndex: 'templateName' },
      { title: '计划时间', dataIndex: 'scheduledAt' },
      { title: '已发送', dataIndex: 'sent', render: (v: boolean) => (v ? '是' : '否') },
    ],
    'lead-exports': [
      { title: 'ID', dataIndex: 'id' },
      { title: '路径', dataIndex: 'filePath' },
      { title: '记录数', dataIndex: 'recordCount' },
      { title: '已邮件', dataIndex: 'emailed', render: (v: boolean) => (v ? '是' : '否') },
      { title: '发送给', dataIndex: 'sentTo' },
      { title: '时间', dataIndex: 'createdAt' },
    ],
  }

  const items = [
    { key: 'follow-up-logs', label: '跟进日志' },
    { key: 'scheduled-messages', label: '延时消息' },
    { key: 'lead-exports', label: '线索导出' },
  ]

  return (
    <Card title="后台任务日志">
      <Tabs activeKey={activeKey} onChange={(k) => setActiveKey(k as LogType)} items={items} />
      <Table
        dataSource={data}
        rowKey="id"
        loading={loading}
        columns={columns[activeKey]}
        pagination={{ pageSize: 10 }}
      />
    </Card>
  )
}
