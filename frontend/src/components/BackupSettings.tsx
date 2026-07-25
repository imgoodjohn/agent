import { useState, useEffect } from 'react'
import { Card, Button, Table, Space, Tag, message, Tabs, DatePicker } from 'antd'
import dayjs from 'dayjs'
import api from '../utils/api'

interface BackupRecord {
  id: string
  filePath: string
  sizeBytes?: number
  status: string
  error?: string
  createdAt: string
}

interface ExportRecord {
  id: string
  filePath: string
  recordCount: number
  emailed: boolean
  sentTo?: string
  createdAt: string
}

interface MetaReportRecord {
  id: string
  accountId: string
  reportDate: string
  filePath?: string
  spend: number
  impressions: number
  clicks: number
  leads: number
  conversions: number
  account?: { name: string; accountId: string }
}

function downloadBlob(res: any, fileName: string, type: string) {
  const blob = new Blob([res.data], { type })
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  window.URL.revokeObjectURL(url)
}

function BackupTab() {
  const [backups, setBackups] = useState<BackupRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [running, setRunning] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/cron/backups')
      setBackups(res.data?.backups || [])
    } catch {
      message.error('加载备份记录失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleBackup = async () => {
    setRunning(true)
    try {
      const res = await api.post('/cron/backup')
      const result = res.data
      if (result.status === 'success') message.success(`备份完成`)
      else message.error(`备份失败: ${result.error}`)
      load()
    } catch {
      message.error('备份失败')
    } finally {
      setRunning(false)
    }
  }

  const handleDownload = async (record: BackupRecord) => {
    try {
      const res = await api.get(`/cron/backups/${record.id}/download`, { responseType: 'blob' })
      downloadBlob(res, record.filePath.split('/').pop() || `backup-${record.id}.sql`, 'application/octet-stream')
    } catch {
      message.error('下载失败')
    }
  }

  const columns = [
    { title: '时间', dataIndex: 'createdAt', render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm:ss') },
    { title: '状态', dataIndex: 'status', render: (v: string) => <Tag color={v === 'success' ? 'green' : 'red'}>{v}</Tag> },
    { title: '大小', dataIndex: 'sizeBytes', render: (v?: number) => (v ? `${(v / 1024 / 1024).toFixed(2)} MB` : '-') },
    { title: '路径', dataIndex: 'filePath', ellipsis: true },
    { title: '操作', render: (_: any, record: BackupRecord) => <Button size="small" disabled={record.status !== 'success'} onClick={() => handleDownload(record)}>下载</Button> },
  ]

  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <Button type="primary" onClick={handleBackup} loading={running}>立即备份</Button>
      </Space>
      <Table dataSource={backups} rowKey="id" columns={columns} loading={loading} pagination={{ pageSize: 10 }} />
    </>
  )
}

function LeadExportsTab() {
  const [exports, setExports] = useState<ExportRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [dates, setDates] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/cron/lead-exports')
      setExports(res.data?.exports || [])
    } catch {
      message.error('加载导出记录失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleGenerate = async () => {
    setGenerating(true)
    try {
      const payload: any = {}
      if (dates?.[0]) payload.startDate = dates[0].toISOString()
      if (dates?.[1]) payload.endDate = dates[1].toISOString()
      await api.post('/cron/export-leads', payload)
      message.success('导出已生成')
      load()
    } catch {
      message.error('导出失败')
    } finally {
      setGenerating(false)
    }
  }

  const handleDownload = async (record: ExportRecord) => {
    try {
      const res = await api.get(`/cron/export-leads/${record.id}/download`, { responseType: 'blob' })
      downloadBlob(res, record.filePath.split('/').pop() || `leads-${record.id}.csv`, 'text/csv')
    } catch {
      message.error('下载失败')
    }
  }

  const columns = [
    { title: '时间', dataIndex: 'createdAt', render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm:ss') },
    { title: '记录数', dataIndex: 'recordCount' },
    { title: '已邮件', dataIndex: 'emailed', render: (v: boolean) => v ? '是' : '否' },
    { title: '收件人', dataIndex: 'sentTo', render: (v?: string) => v || '-' },
    { title: '操作', render: (_: any, record: ExportRecord) => <Button size="small" onClick={() => handleDownload(record)}>下载 CSV</Button> },
  ]

  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <DatePicker.RangePicker value={dates} onChange={(d) => setDates(d as any)} allowClear />
        <Button type="primary" onClick={handleGenerate} loading={generating}>生成线索 CSV</Button>
      </Space>
      <Table dataSource={exports} rowKey="id" columns={columns} loading={loading} pagination={{ pageSize: 10 }} />
    </>
  )
}

function MetaReportsTab() {
  const [reports, setReports] = useState<MetaReportRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/cron/meta-reports')
      setReports(res.data?.reports || [])
    } catch {
      message.error('加载日报失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const handleGenerate = async () => {
    setGenerating(true)
    try {
      await api.post('/cron/meta-report')
      message.success('日报已生成')
      load()
    } catch {
      message.error('生成失败')
    } finally {
      setGenerating(false)
    }
  }

  const handleDownload = async (record: MetaReportRecord) => {
    if (!record.filePath) return
    try {
      const res = await api.get(`/cron/meta-reports/${record.id}/download`, { responseType: 'blob' })
      downloadBlob(res, record.filePath.split('/').pop() || `meta-report-${record.id}.csv`, 'text/csv')
    } catch {
      message.error('下载失败')
    }
  }

  const columns = [
    { title: '账户', render: (_: any, record: MetaReportRecord) => record.account?.name || record.accountId },
    { title: '日期', dataIndex: 'reportDate', render: (v: string) => dayjs(v).format('YYYY-MM-DD') },
    { title: '花费', dataIndex: 'spend' },
    { title: '展示', dataIndex: 'impressions' },
    { title: '点击', dataIndex: 'clicks' },
    { title: '线索', dataIndex: 'leads' },
    { title: '转化', dataIndex: 'conversions' },
    { title: '操作', render: (_: any, record: MetaReportRecord) => <Button size="small" disabled={!record.filePath} onClick={() => handleDownload(record)}>下载 CSV</Button> },
  ]

  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <Button type="primary" onClick={handleGenerate} loading={generating}>生成今日 Meta 日报</Button>
      </Space>
      <Table dataSource={reports} rowKey="id" columns={columns} loading={loading} pagination={{ pageSize: 10 }} />
    </>
  )
}

export default function BackupSettings() {
  return (
    <Card>
      <Tabs
        items={[
          { key: 'backup', label: '数据库备份', children: <BackupTab /> },
          { key: 'leadExports', label: '线索导出', children: <LeadExportsTab /> },
          { key: 'metaReports', label: 'Meta 日报', children: <MetaReportsTab /> },
        ]}
      />
    </Card>
  )
}
