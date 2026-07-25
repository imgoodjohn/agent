import { useState, useEffect, useMemo } from 'react'
import { Card, Table, Button, Form, Input, Space, message, InputNumber, Select, Switch, Modal, Tag, Tabs, DatePicker, Statistic, Row, Col, Radio } from 'antd'
import dayjs from 'dayjs'
import api from '../utils/api'
import { Line, Column, Pie, Area, Funnel, DualAxes } from '@ant-design/plots'

const AnyArea = Area as any
const AnyPie = Pie as any
const AnyFunnel = Funnel as any
const AnyDualAxes = DualAxes as any

interface AdAccount {
  id: string
  name: string
  accountId: string
  accessToken?: string
  isActive: boolean
  lastSyncedAt?: string
}

interface BudgetRule {
  id: string
  name: string
  metric: string
  operator: string
  threshold: number
  action: string
  amount?: number
  adjustmentType: string
  scope: string
  targetId?: string
  isActive: boolean
}

const metricOptions = [
  { value: 'cpl', label: 'CPL（单线索成本）' },
  { value: 'spend', label: '花费' },
  { value: 'roas', label: 'ROAS' },
  { value: 'ctr', label: 'CTR' },
  { value: 'cpc', label: 'CPC' },
  { value: 'conversions', label: '转化数' },
]

const operatorOptions = [
  { value: 'gt', label: '大于' },
  { value: 'gte', label: '大于等于' },
  { value: 'lt', label: '小于' },
  { value: 'lte', label: '小于等于' },
  { value: 'eq', label: '等于' },
]

const actionOptions = [
  { value: 'increase', label: '增加预算' },
  { value: 'decrease', label: '减少预算' },
  { value: 'pause', label: '暂停' },
  { value: 'activate', label: '启用' },
]

const adjustmentTypeOptions = [
  { value: 'absolute', label: '固定金额' },
  { value: 'percent', label: '百分比' },
]

const scopeOptions = [
  { value: 'account', label: '账户' },
  { value: 'campaign', label: '指定 campaign' },
  { value: 'adset', label: '指定 adset' },
]

const metricLabelMap: Record<string, string> = {
  cpl: 'CPL',
  spend: '花费',
  roas: 'ROAS',
  ctr: 'CTR',
  cpc: 'CPC',
  conversions: '转化数',
}

const operatorLabelMap: Record<string, string> = {
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
  eq: '=',
}

const actionLabelMap: Record<string, string> = {
  increase: '增加预算',
  decrease: '减少预算',
  pause: '暂停',
  activate: '启用',
}

export default function MetaAdsSettings() {
  const [accounts, setAccounts] = useState<AdAccount[]>([])
  const [rules, setRules] = useState<BudgetRule[]>([])
  const [campaigns, setCampaigns] = useState<any[]>([])
  const [adsets, setAdsets] = useState<any[]>([])
  const [reports, setReports] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState('accounts')
  const [comparisonDateRange, setComparisonDateRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null)
  const [comparison, setComparison] = useState<any>(null)
  const [comparisonLoading, setComparisonLoading] = useState(false)
  const [insights, setInsights] = useState<any[]>([])
  const [insightsLoading, setInsightsLoading] = useState(false)
  const [chartMetric, setChartMetric] = useState('spend')
  const [chartGroupBy, setChartGroupBy] = useState<'day' | 'hour'>('day')
  const [chartType, setChartType] = useState<'line' | 'area' | 'column' | 'dual' | 'pie' | 'funnel'>('line')

  const pieData = useMemo(() => {
    const map = new Map<string, number>()
    insights.forEach((i: any) => {
      const spend = Number(i.spend || 0)
      if (spend > 0) map.set(i.account, (map.get(i.account) || 0) + spend)
    })
    return Array.from(map.entries()).map(([account, value]) => ({ account, value }))
  }, [insights])

  const funnelData = useMemo(() => {
    const sums = { impressions: 0, clicks: 0, leads: 0, conversions: 0 }
    insights.forEach((i: any) => {
      sums.impressions += Number(i.impressions || 0)
      sums.clicks += Number(i.clicks || 0)
      sums.leads += Number(i.leads || 0)
      sums.conversions += Number(i.conversions || 0)
    })
    return [
      { stage: '展示', count: sums.impressions },
      { stage: '点击', count: sums.clicks },
      { stage: '线索', count: sums.leads },
      { stage: '转化', count: sums.conversions },
    ]
  }, [insights])

  const [accountModalOpen, setAccountModalOpen] = useState(false)
  const [accountForm] = Form.useForm()

  const [ruleModalOpen, setRuleModalOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<BudgetRule | null>(null)
  const [ruleForm] = Form.useForm()

  const load = async () => {
    setLoading(true)
    try {
      const [aRes, rRes, cRes, adRes, repRes] = await Promise.all([
        api.get('/meta/accounts'),
        api.get('/meta/budget-rules'),
        api.get('/meta/campaigns').catch(() => ({ data: { campaigns: [] } })),
        api.get('/meta/adsets').catch(() => ({ data: { adsets: [] } })),
        api.get('/meta/reports/daily').catch(() => ({ data: { data: { reports: [] } } })),
      ])
      setAccounts(aRes.data.accounts || [])
      setRules(rRes.data.rules || [])
      setCampaigns(cRes.data.campaigns || [])
      setAdsets(adRes.data.adsets || [])
      setReports(repRes.data.data?.reports || [])
    } catch {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  const loadComparison = async (dates?: [dayjs.Dayjs | null, dayjs.Dayjs | null] | null) => {
    setComparisonLoading(true)
    try {
      const params: any = {}
      if (dates?.[0] && dates?.[1]) {
        params.startDate = dates[0].toISOString()
        params.endDate = dates[1].toISOString()
      }
      const res = await api.get('/meta/comparison', { params })
      setComparison(res.data.data)
    } catch {
      message.error('加载对比报表失败')
    } finally {
      setComparisonLoading(false)
    }
  }

  const loadInsights = async (dates?: [dayjs.Dayjs | null, dayjs.Dayjs | null] | null, groupBy: 'day' | 'hour' = 'day') => {
    setInsightsLoading(true)
    try {
      const params: any = { groupBy }
      if (dates?.[0] && dates?.[1]) {
        params.startDate = dates[0].toISOString()
        params.endDate = dates[1].toISOString()
      }
      const res = await api.get('/meta/insights', { params })
      setInsights(res.data.data?.insights || [])
    } catch {
      message.error('加载趋势数据失败')
    } finally {
      setInsightsLoading(false)
    }
  }

  useEffect(() => {
    load()
    loadComparison()
    loadInsights()
  }, [])

  const handleAddAccount = async (values: any) => {
    try {
      await api.post('/meta/accounts', values)
      message.success('账户已添加')
      accountForm.resetFields()
      setAccountModalOpen(false)
      load()
    } catch {
      message.error('添加失败')
    }
  }

  const handleToggleAccount = async (record: AdAccount, checked: boolean) => {
    try {
      await api.put(`/meta/accounts/${record.id}`, { isActive: checked })
      message.success(checked ? '账户已启用' : '账户已禁用')
      load()
    } catch {
      message.error('更新失败')
    }
  }

  const handleDeleteAccount = async (id: string) => {
    try {
      await api.delete(`/meta/accounts/${id}`)
      message.success('已删除')
      load()
    } catch {
      message.error('删除失败')
    }
  }

  const handleSync = async (id: string) => {
    try {
      await api.post(`/meta/sync/${id}`)
      message.success('同步已触发')
      load()
    } catch {
      message.error('同步失败')
    }
  }

  const handleSyncAll = async () => {
    try {
      await api.post('/meta/sync-all')
      message.success('全部同步已触发')
      load()
    } catch {
      message.error('同步失败')
    }
  }

  const handleRuleSubmit = async (values: any) => {
    try {
      if (editingRule) {
        await api.put(`/meta/budget-rules/${editingRule.id}`, values)
        message.success('规则已更新')
      } else {
        await api.post('/meta/budget-rules', values)
        message.success('规则已添加')
      }
      ruleForm.resetFields()
      setRuleModalOpen(false)
      setEditingRule(null)
      load()
    } catch {
      message.error('保存失败')
    }
  }

  const handleToggleRule = async (record: BudgetRule, checked: boolean) => {
    try {
      await api.put(`/meta/budget-rules/${record.id}`, { isActive: checked })
      message.success(checked ? '规则已启用' : '规则已禁用')
      load()
    } catch {
      message.error('更新失败')
    }
  }

  const handleDeleteRule = async (id: string) => {
    try {
      await api.delete(`/meta/budget-rules/${id}`)
      message.success('已删除')
      load()
    } catch {
      message.error('删除失败')
    }
  }

  const handleApplyRules = async () => {
    try {
      await api.post('/meta/apply-budget-rules')
      message.success('预算规则已应用')
      load()
    } catch {
      message.error('应用失败')
    }
  }

  const actionWatch = Form.useWatch('action', ruleForm)
  const scopeWatch = Form.useWatch('scope', ruleForm)

  const openCreateRule = () => {
    setEditingRule(null)
    ruleForm.resetFields()
    ruleForm.setFieldsValue({
      metric: 'cpl',
      operator: 'gt',
      action: 'pause',
      adjustmentType: 'absolute',
      scope: 'account',
      isActive: true,
    })
    setRuleModalOpen(true)
  }

  const openEditRule = (record: BudgetRule) => {
    setEditingRule(record)
    ruleForm.setFieldsValue({
      name: record.name,
      metric: record.metric,
      operator: record.operator,
      threshold: record.threshold,
      action: record.action,
      amount: record.amount,
      adjustmentType: record.adjustmentType,
      scope: record.scope,
      targetId: record.targetId,
      isActive: record.isActive,
    })
    setRuleModalOpen(true)
  }

  const accountColumns = [
    { title: '名称', dataIndex: 'name' },
    { title: '账户 ID', dataIndex: 'accountId' },
    {
      title: '状态',
      dataIndex: 'isActive',
      render: (v: boolean, record: AdAccount) => (
        <Switch checked={v} onChange={(checked) => handleToggleAccount(record, checked)} />
      ),
    },
    {
      title: '上次同步',
      dataIndex: 'lastSyncedAt',
      render: (v?: string) => (v ? dayjs(v).format('MM-DD HH:mm') : '-'),
    },
    {
      title: '操作',
      render: (_: any, record: AdAccount) => (
        <Space>
          <Button size="small" onClick={() => handleSync(record.id)}>同步</Button>
          <Button size="small" danger onClick={() => handleDeleteAccount(record.id)}>删除</Button>
        </Space>
      ),
    },
  ]

  const ruleColumns = [
    { title: '名称', dataIndex: 'name' },
    { title: '范围', dataIndex: 'scope', render: (v: string) => scopeOptions.find((o) => o.value === v)?.label || v },
    { title: '目标', dataIndex: 'targetId', render: (v?: string) => v || '-' },
    {
      title: '条件',
      render: (_: any, record: BudgetRule) => (
        <span>{metricLabelMap[record.metric] || record.metric} {operatorLabelMap[record.operator] || record.operator} {record.threshold}</span>
      ),
    },
    {
      title: '动作',
      render: (_: any, record: BudgetRule) => (
        <Space>
          <Tag color={record.action === 'pause' ? 'red' : record.action === 'activate' ? 'green' : 'blue'}>{actionLabelMap[record.action] || record.action}</Tag>
          {record.amount ? <span>{record.amount}{record.adjustmentType === 'percent' ? '%' : ''}</span> : null}
        </Space>
      ),
    },
    {
      title: '启用',
      dataIndex: 'isActive',
      render: (v: boolean, record: BudgetRule) => (
        <Switch checked={v} onChange={(checked) => handleToggleRule(record, checked)} />
      ),
    },
    {
      title: '操作',
      render: (_: any, record: BudgetRule) => (
        <Space>
          <Button size="small" onClick={() => openEditRule(record)}>编辑</Button>
          <Button size="small" danger onClick={() => handleDeleteRule(record.id)}>删除</Button>
        </Space>
      ),
    },
  ]

  const campaignColumns = [
    { title: '名称', dataIndex: 'name' },
    { title: '状态', dataIndex: 'status', render: (v: string) => <Tag color={v === 'ACTIVE' ? 'green' : 'default'}>{v}</Tag> },
    { title: '花费', dataIndex: 'spend' },
    { title: '展示', dataIndex: 'impressions' },
    { title: '点击', dataIndex: 'clicks' },
    { title: '线索', dataIndex: 'leads' },
    { title: 'CPL', dataIndex: 'cpl', render: (v?: number) => (v ? v.toFixed(2) : '-') },
    { title: 'ROAS', dataIndex: 'roas', render: (v?: number) => (v ? v.toFixed(2) : '-') },
  ]

  const adsetColumns = [
    { title: '名称', dataIndex: 'name' },
    { title: 'Campaign', render: (_: any, record: any) => record.campaign?.name || '-' },
    { title: '状态', dataIndex: 'status', render: (v: string) => <Tag color={v === 'ACTIVE' ? 'green' : 'default'}>{v}</Tag> },
    { title: '花费', dataIndex: 'spend' },
    { title: '展示', dataIndex: 'impressions' },
    { title: '点击', dataIndex: 'clicks' },
    { title: '线索', dataIndex: 'leads' },
    { title: 'CPL', dataIndex: 'cpl', render: (v?: number) => (v ? v.toFixed(2) : '-') },
    { title: 'ROAS', dataIndex: 'roas', render: (v?: number) => (v ? v.toFixed(2) : '-') },
  ]

  const reportColumns = [
    { title: '账户', render: (_: any, record: any) => record.account?.name || record.accountId },
    { title: '日期', dataIndex: 'reportDate', render: (v: string) => dayjs(v).format('YYYY-MM-DD') },
    { title: '花费', dataIndex: 'spend' },
    { title: '展示', dataIndex: 'impressions' },
    { title: '点击', dataIndex: 'clicks' },
    { title: '线索', dataIndex: 'leads' },
    { title: '转化', dataIndex: 'conversions' },
    { title: 'CPL', dataIndex: 'cpl', render: (v?: number) => (v ? v.toFixed(2) : '-') },
    { title: 'CTR', dataIndex: 'ctr', render: (v?: number) => (v ? `${v.toFixed(2)}%` : '-') },
    { title: 'CPC', dataIndex: 'cpc', render: (v?: number) => (v ? v.toFixed(2) : '-') },
    { title: 'ROAS', dataIndex: 'roas', render: (v?: number) => (v ? v.toFixed(2) : '-') },
    {
      title: 'CSV',
      render: (_: any, record: any) => (
        <Button size="small" onClick={() => downloadReport(record.id)}>下载</Button>
      ),
    },
  ]

  const comparisonColumns = [
    { title: '账户', dataIndex: 'accountName' },
    { title: 'ID', dataIndex: 'externalAccountId' },
    { title: '花费', dataIndex: 'spend' },
    { title: '展示', dataIndex: 'impressions' },
    { title: '点击', dataIndex: 'clicks' },
    { title: '线索', dataIndex: 'leads' },
    { title: '转化', dataIndex: 'conversions' },
    { title: 'CPL', dataIndex: 'cpl', render: (v?: number) => (v ? v.toFixed(2) : '-') },
    { title: 'CTR', dataIndex: 'ctr', render: (v?: number) => (v ? `${v.toFixed(2)}%` : '-') },
    { title: 'CPC', dataIndex: 'cpc', render: (v?: number) => (v ? v.toFixed(2) : '-') },
    { title: 'ROAS', dataIndex: 'roas', render: (v?: number) => (v ? v.toFixed(2) : '-') },
  ]

  const trendColumns = [
    { title: '账户', render: (_: any, record: any) => record.account?.name || record.accountId },
    { title: '日期', dataIndex: 'reportDate', render: (v: string) => dayjs(v).format('YYYY-MM-DD') },
    { title: '花费', dataIndex: 'spend' },
    { title: '线索', dataIndex: 'leads' },
    { title: 'CPL', dataIndex: 'cpl', render: (v?: number) => (v ? v.toFixed(2) : '-') },
    { title: 'ROAS', dataIndex: 'roas', render: (v?: number) => (v ? v.toFixed(2) : '-') },
  ]

  const downloadReport = async (id: string) => {
    try {
      const res = await api.get(`/cron/meta-reports/${id}/download`, { responseType: 'blob' })
      const blob = new Blob([res.data], { type: 'text/csv' })
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `meta-report-${id}.csv`
      a.click()
      window.URL.revokeObjectURL(url)
    } catch {
      message.error('下载失败')
    }
  }

  return (
    <Card loading={loading}>
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'accounts',
            label: '广告账户',
            children: (
              <>
                <Space style={{ marginBottom: 16 }}>
                  <Button type="primary" onClick={() => setAccountModalOpen(true)}>添加账户</Button>
                  <Button onClick={handleSyncAll}>全部同步</Button>
                </Space>
                <Table dataSource={accounts} rowKey="id" columns={accountColumns} pagination={{ pageSize: 10 }} />
              </>
            ),
          },
          {
            key: 'rules',
            label: '预算调控规则',
            children: (
              <>
                <Space style={{ marginBottom: 16 }}>
                  <Button type="primary" onClick={openCreateRule}>新增规则</Button>
                  <Button onClick={handleApplyRules}>立即应用规则</Button>
                </Space>
                <Table dataSource={rules} rowKey="id" columns={ruleColumns} pagination={{ pageSize: 10 }} />
              </>
            ),
          },
          {
            key: 'campaigns',
            label: 'Campaign 数据',
            children: (
              <Table dataSource={campaigns} rowKey="id" columns={campaignColumns} pagination={{ pageSize: 10 }} />
            ),
          },
          {
            key: 'reports',
            label: '日报',
            children: (
              <>
                <Space style={{ marginBottom: 16 }}>
                  <Button onClick={async () => { try { await api.post('/cron/meta-report'); message.success('已生成今日日报'); load() } catch { message.error('生成失败') } }}>生成今日日报</Button>
                </Space>
                <Table dataSource={reports} rowKey="id" columns={reportColumns} pagination={{ pageSize: 10 }} />
              </>
            ),
          },
          {
            key: 'adsets',
            label: 'Adset 数据',
            children: (
              <Table dataSource={adsets} rowKey="id" columns={adsetColumns} pagination={{ pageSize: 10 }} />
            ),
          },
          {
            key: 'trends',
            label: '趋势分析',
            children: (
              <>
                <Space style={{ marginBottom: 16 }} wrap>
                  <DatePicker.RangePicker
                    value={comparisonDateRange}
                    onChange={(dates) => {
                      setComparisonDateRange(dates as [dayjs.Dayjs | null, dayjs.Dayjs | null])
                      loadInsights(dates as [dayjs.Dayjs | null, dayjs.Dayjs | null], chartGroupBy)
                    }}
                    allowClear
                  />
                  <Radio.Group value={chartGroupBy} onChange={(e) => { setChartGroupBy(e.target.value); loadInsights(comparisonDateRange, e.target.value) }}>
                    <Radio.Button value="day">按天</Radio.Button>
                    <Radio.Button value="hour">按小时</Radio.Button>
                  </Radio.Group>
                  <Select value={chartMetric} onChange={setChartMetric} options={metricOptions} style={{ width: 160 }} />
                  <Select
                    value={chartType}
                    onChange={setChartType}
                    options={[
                      { value: 'line', label: '折线图' },
                      { value: 'area', label: '面积图' },
                      { value: 'column', label: '柱状图' },
                      { value: 'dual', label: '双轴（花费+ROAS）' },
                      { value: 'pie', label: '花费占比' },
                      { value: 'funnel', label: '转化漏斗' },
                    ]}
                    style={{ width: 160 }}
                  />
                  <Button onClick={() => loadInsights(comparisonDateRange, chartGroupBy)}>刷新</Button>
                </Space>
                {(chartType === 'line' || chartType === 'area' || chartType === 'column') && (
                  chartType === 'area' ? (
                    <AnyArea data={insights} loading={insightsLoading} xField="date" yField={chartMetric} seriesField="account" yAxis={{ title: { text: metricLabelMap[chartMetric] || chartMetric } }} legend={{ position: 'top' }} />
                  ) : chartType === 'column' ? (
                    <Column data={insights} loading={insightsLoading} xField="date" yField={chartMetric} seriesField="account" isGroup yAxis={{ title: { text: metricLabelMap[chartMetric] || chartMetric } }} legend={{ position: 'top' }} />
                  ) : (
                    <Line data={insights} loading={insightsLoading} xField="date" yField={chartMetric} seriesField="account" yAxis={{ title: { text: metricLabelMap[chartMetric] || chartMetric } }} legend={{ position: 'top' }} smooth point={{ size: 3, shape: 'circle' }} />
                  )
                )}
                {chartType === 'dual' && (
                  <AnyDualAxes
                    data={[insights, insights]}
                    loading={insightsLoading}
                    xField="date"
                    yField={['spend', 'roas']}
                    geometryOptions={[
                      { geometry: 'column', color: '#5B8FF9', label: { content: '花费' } },
                      { geometry: 'line', color: '#F6BD16', label: { content: 'ROAS' }, point: { size: 3 } },
                    ]}
                    legend={{ position: 'top' }}
                  />
                )}
                {chartType === 'pie' && (
                  <AnyPie data={pieData} loading={insightsLoading} angleField="value" colorField="account" radius={0.8} label={{ type: 'outer', content: '{name}: {value}' }} />
                )}
                {chartType === 'funnel' && (
                  <AnyFunnel data={funnelData} loading={insightsLoading} xField="stage" yField="count" />
                )}
              </>
            ),
          },
          {
            key: 'comparison',
            label: '多账户对比',
            children: (
              <>
                <Space style={{ marginBottom: 16 }}>
                  <DatePicker.RangePicker
                    value={comparisonDateRange}
                    onChange={(dates) => {
                      setComparisonDateRange(dates as [dayjs.Dayjs | null, dayjs.Dayjs | null])
                      loadComparison(dates as [dayjs.Dayjs | null, dayjs.Dayjs | null])
                    }}
                    allowClear
                  />
                  <Button onClick={() => loadComparison(comparisonDateRange)}>刷新</Button>
                </Space>
                {comparison && (
                  <>
                    <Row gutter={16} style={{ marginBottom: 16 }}>
                      <Col span={4}><Statistic title="总花费" value={Number(comparison.summary?.spend || 0).toFixed(2)} /></Col>
                      <Col span={4}><Statistic title="总展示" value={comparison.summary?.impressions || 0} /></Col>
                      <Col span={4}><Statistic title="总点击" value={comparison.summary?.clicks || 0} /></Col>
                      <Col span={4}><Statistic title="总线索" value={comparison.summary?.leads || 0} /></Col>
                      <Col span={4}><Statistic title="总转化" value={comparison.summary?.conversions || 0} /></Col>
                      <Col span={4}><Statistic title="ROAS" value={comparison.summary?.roas ? Number(comparison.summary.roas).toFixed(2) : '-'} /></Col>
                    </Row>
                    <Table dataSource={comparison.comparisons || []} rowKey="accountId" columns={comparisonColumns} loading={comparisonLoading} pagination={{ pageSize: 10 }} style={{ marginBottom: 16 }} />
                    <h4>每日趋势</h4>
                    <Table dataSource={comparison.trends || []} rowKey={(r: any) => `${r.accountId}-${r.reportDate}`} columns={trendColumns} loading={comparisonLoading} pagination={{ pageSize: 10 }} />
                  </>
                )}
              </>
            ),
          },
        ]}
      />

      <Modal title="添加 Meta 广告账户" open={accountModalOpen} onCancel={() => setAccountModalOpen(false)} onOk={() => accountForm.submit()}>
        <Form form={accountForm} layout="vertical" onFinish={handleAddAccount}>
          <Form.Item name="name" label="账户名称" rules={[{ required: true }]}>
            <Input placeholder="例如：主账户" />
          </Form.Item>
          <Form.Item name="accountId" label="账户 ID" rules={[{ required: true }]}>
            <Input placeholder="act_xxx 或 数字 ID" />
          </Form.Item>
          <Form.Item name="accessToken" label="Access Token" rules={[{ required: true }]}>
            <Input.Password placeholder="Access Token" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={editingRule ? '编辑规则' : '新增规则'}
        open={ruleModalOpen}
        onCancel={() => { setRuleModalOpen(false); setEditingRule(null) }}
        onOk={() => ruleForm.submit()}
        width={640}
      >
        <Form form={ruleForm} layout="vertical" onFinish={handleRuleSubmit}>
          <Form.Item name="name" label="规则名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Space style={{ width: '100%' }}>
            <Form.Item name="metric" label="指标" rules={[{ required: true }]} style={{ width: 180 }}>
              <Select options={metricOptions} />
            </Form.Item>
            <Form.Item name="operator" label="操作符" rules={[{ required: true }]} style={{ width: 120 }}>
              <Select options={operatorOptions} />
            </Form.Item>
            <Form.Item name="threshold" label="阈值" rules={[{ required: true }]} style={{ width: 160 }}>
              <InputNumber style={{ width: '100%' }} />
            </Form.Item>
          </Space>
          <Space style={{ width: '100%' }} align="start">
            <Form.Item name="action" label="动作" rules={[{ required: true }]} style={{ width: 160 }}>
              <Select options={actionOptions} />
            </Form.Item>
            {(actionWatch === 'increase' || actionWatch === 'decrease') && (
              <>
                <Form.Item name="amount" label="调整金额" rules={[{ required: true }]} style={{ width: 140 }}>
                  <InputNumber style={{ width: '100%' }} min={0} />
                </Form.Item>
                <Form.Item name="adjustmentType" label="调整方式" rules={[{ required: true }]} style={{ width: 140 }}>
                  <Select options={adjustmentTypeOptions} />
                </Form.Item>
              </>
            )}
          </Space>
          <Space style={{ width: '100%' }} align="start">
            <Form.Item name="scope" label="作用范围" rules={[{ required: true }]} style={{ width: 160 }}>
              <Select options={scopeOptions} />
            </Form.Item>
            {scopeWatch === 'campaign' && (
              <Form.Item name="targetId" label="目标 Campaign" rules={[{ required: true }]} style={{ width: 260 }}>
                <Select
                  showSearch
                  placeholder="选择或搜索 campaign"
                  options={campaigns.map((c: any) => ({ value: c.externalId, label: `${c.name} (${c.externalId})` }))}
                  filterOption={(input, option) => (option?.label ?? '').toLowerCase().includes(input.toLowerCase())}
                />
              </Form.Item>
            )}
            {scopeWatch === 'adset' && (
              <Form.Item name="targetId" label="目标 Adset" rules={[{ required: true }]} style={{ width: 260 }}>
                <Select
                  showSearch
                  placeholder="选择或搜索 adset"
                  options={adsets.map((a: any) => ({ value: a.externalId, label: `${a.name} (${a.externalId})` }))}
                  filterOption={(input, option) => (option?.label ?? '').toLowerCase().includes(input.toLowerCase())}
                />
              </Form.Item>
            )}
          </Space>
          <Form.Item name="isActive" label="启用" valuePropName="checked" initialValue={true}>
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  )
}
