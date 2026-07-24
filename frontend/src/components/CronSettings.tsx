import { useState, useEffect } from 'react'
import { Card, Table, Switch, Input, Button, Space, InputNumber, message } from 'antd'
import api from '../utils/api'

interface CronConfig {
  id: string
  name: string
  schedule: string
  enabled: boolean
  threshold?: { minSpend?: number; minLeads?: number; minConversions?: number }
  description?: string
}

export default function CronSettings() {
  const [configs, setConfigs] = useState<CronConfig[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [edits, setEdits] = useState<Record<string, Partial<CronConfig>>>({})

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/cron/configs')
      setConfigs(res.data?.configs || [])
      setEdits({})
    } catch {
      message.error('加载定时任务配置失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const updateEdit = (id: string, patch: Partial<CronConfig>) => {
    setEdits((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }

  const updateThreshold = (id: string, key: keyof NonNullable<CronConfig['threshold']>, value?: number) => {
    setEdits((prev) => {
      const current = prev[id]?.threshold || configs.find((c) => c.id === id)?.threshold || {}
      return { ...prev, [id]: { ...prev[id], threshold: { ...current, [key]: value } } }
    })
  }

  const handleSave = async (id: string) => {
    setSaving(true)
    try {
      const original = configs.find((c) => c.id === id)
      const patch = edits[id] || {}
      const payload = {
        schedule: patch.schedule ?? original?.schedule,
        enabled: patch.enabled ?? original?.enabled,
        threshold: patch.threshold ?? original?.threshold,
        description: patch.description ?? original?.description,
      }
      await api.put(`/cron/configs/${id}`, payload)
      message.success('已保存')
      setEdits((prev) => { const n = { ...prev }; delete n[id]; return n })
      load()
    } catch {
      message.error('保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleReload = async () => {
    setReloading(true)
    try {
      await api.post('/cron/reload')
      message.success('定时任务已重载')
    } catch {
      message.error('重载失败')
    } finally {
      setReloading(false)
    }
  }

  const columns = [
    { title: '任务', dataIndex: 'name' },
    { title: '说明', dataIndex: 'description' },
    {
      title: 'Cron 表达式',
      dataIndex: 'id',
      render: (_: any, record: CronConfig) => (
        <Input
          value={edits[record.id]?.schedule ?? record.schedule}
          onChange={(e) => updateEdit(record.id, { schedule: e.target.value })}
          style={{ width: 160 }}
        />
      ),
    },
    {
      title: '启用',
      dataIndex: 'id',
      render: (_: any, record: CronConfig) => (
        <Switch
          checked={edits[record.id]?.enabled ?? record.enabled}
          onChange={(v) => updateEdit(record.id, { enabled: v })}
        />
      ),
    },
    {
      title: '阈值（minSpend / minLeads / minConversions）',
      dataIndex: 'id',
      render: (_: any, record: CronConfig) => (
        <Space>
          <InputNumber
            placeholder="花费"
            value={(edits[record.id]?.threshold ?? record.threshold)?.minSpend ?? 0}
            onChange={(v) => updateThreshold(record.id, 'minSpend', v ?? 0)}
            style={{ width: 90 }}
          />
          <InputNumber
            placeholder="线索"
            value={(edits[record.id]?.threshold ?? record.threshold)?.minLeads ?? 0}
            onChange={(v) => updateThreshold(record.id, 'minLeads', v ?? 0)}
            style={{ width: 90 }}
          />
          <InputNumber
            placeholder="转化"
            value={(edits[record.id]?.threshold ?? record.threshold)?.minConversions ?? 0}
            onChange={(v) => updateThreshold(record.id, 'minConversions', v ?? 0)}
            style={{ width: 90 }}
          />
        </Space>
      ),
    },
    {
      title: '操作',
      render: (_: any, record: CronConfig) => (
        <Button type="primary" size="small" disabled={!edits[record.id]} onClick={() => handleSave(record.id)} loading={saving}>保存</Button>
      ),
    },
  ]

  return (
    <Card>
      <Space style={{ marginBottom: 16 }}>
        <Button onClick={load} loading={loading}>刷新</Button>
        <Button type="primary" onClick={handleReload} loading={reloading}>重载定时任务</Button>
      </Space>
      <Table dataSource={configs} rowKey="id" columns={columns} loading={loading} pagination={false} />
    </Card>
  )
}
