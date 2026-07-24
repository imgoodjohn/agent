import { useState, useEffect } from 'react'
import { Card, Table, Switch, Input, Button, Space, InputNumber, message, Radio, Alert, Select } from 'antd'
import api from '../utils/api'

const scheduleOptions = [
  { label: '每5分钟', value: '*/5 * * * *' },
  { label: '每15分钟', value: '*/15 * * * *' },
  { label: '每30分钟', value: '*/30 * * * *' },
  { label: '每1小时', value: '0 * * * *' },
  { label: '每3小时', value: '0 */3 * * *' },
  { label: '每6小时', value: '0 */6 * * *' },
  { label: '每天0点', value: '0 0 * * *' },
  { label: '每天1点', value: '0 1 * * *' },
  { label: '每天2点', value: '0 2 * * *' },
  { label: '每天3点', value: '0 3 * * *' },
  { label: '每天4点', value: '0 4 * * *' },
  { label: '自定义 Cron', value: 'custom' },
]

interface CronConfig {
  id: string
  name: string
  schedule: string
  enabled: boolean
  threshold?: { mode?: 'all' | 'any' | 'spend' | 'disabled'; minSpend?: number; minLeads?: number; minConversions?: number }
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

  const updateThreshold = (id: string, key: keyof NonNullable<CronConfig['threshold']>, value?: number | string) => {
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

  const thresholdColumns = [
    { title: '任务', dataIndex: 'name' },
    { title: '说明', dataIndex: 'description' },
    {
      title: '执行频率',
      dataIndex: 'id',
      render: (_: any, record: CronConfig) => {
        const current = edits[record.id]?.schedule ?? record.schedule
        const selected = scheduleOptions.some((o) => o.value === current) ? current : 'custom'
        return (
          <Space direction="vertical" size="small" style={{ minWidth: 180 }}>
            <Select
              value={selected}
              onChange={(v) => updateEdit(record.id, { schedule: v === 'custom' ? current : v })}
              options={scheduleOptions}
              style={{ width: 160 }}
            />
            {selected === 'custom' && (
              <Input
                value={current}
                onChange={(e) => updateEdit(record.id, { schedule: e.target.value })}
                placeholder="* * * * *"
                style={{ width: 160 }}
              />
            )}
          </Space>
        )
      },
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
      title: '同步阈值判断方式',
      dataIndex: 'id',
      render: (_: any, record: CronConfig) => record.name === 'meta-sync' ? (
        <Radio.Group
          value={(edits[record.id]?.threshold ?? record.threshold)?.mode || 'any'}
          onChange={(e) => updateThreshold(record.id, 'mode', e.target.value)}
          optionType="button"
          buttonStyle="solid"
          size="small"
          options={[
            { label: '任一指标低于阈值', value: 'any' },
            { label: '全部指标低于阈值', value: 'all' },
            { label: '仅看花费', value: 'spend' },
            { label: '关闭阈值过滤', value: 'disabled' },
          ]}
        />
      ) : '-',
    },
    {
      title: '阈值（minSpend / minLeads / minConversions）',
      dataIndex: 'id',
      render: (_: any, record: CronConfig) => record.name === 'meta-sync' ? (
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
      ) : '-',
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
      <Alert
        type="info"
        showIcon
        message="Meta 同步阈值说明"
        description={
          <>
            系统每小时会读取 Meta 广告账户的最近一次日报数据，并按你选的判断方式决定是否调 Meta API 同步：<br />
            <b>任一指标低于阈值</b>：花费、线索、转化三个指标里，任意一个没达到阈值，就跳过同步（推荐，避免对零活跃账户浪费 API 调用）。<br />
            <b>全部指标低于阈值</b>：三个指标全部没达到阈值，才跳过同步（更宽松）。<br />
            <b>仅看花费</b>：只看 spend 是否达标，其他两个指标忽略。<br />
            从来没有同步过的新账户不会跳过。修改后点击「重载定时任务」即可生效。
          </>
        }
        style={{ marginBottom: 16 }}
      />
      <Table dataSource={configs} rowKey="id" columns={thresholdColumns} loading={loading} pagination={false} />
    </Card>
  )
}
