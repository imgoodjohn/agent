import { useState, useEffect, useMemo } from 'react'
import {
  Card,
  Table,
  Button,
  Input,
  InputNumber,
  Space,
  Modal,
  Form,
  message,
  Tag,
  Tabs,
  Select,
  Typography,
  List,
  Badge,
  AutoComplete,
  Row,
  Col,
  Statistic,
  Tooltip,
} from 'antd'
import {
  SearchOutlined,
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  RobotOutlined,
  ImportOutlined,
} from '@ant-design/icons'
import api from '../utils/api'
import { formatLocalTime } from '../utils/time'
import type { ColumnsType } from 'antd/es/table'
import { Column } from '@ant-design/plots'

const { TextArea } = Input
const { Text } = Typography

interface Document {
  id: string
  title: string
  content: string
  type: string
  category?: string
  tags: string[]
  sourceUrl?: string
  status: string
  language: string
  chunkSize: number
  chunkOverlap: number
  lastIndexedAt?: string
  createdAt: string
  updatedAt: string
}

interface SearchResult {
  chunkId: string
  content: string
  chunkIndex: number
  score: number
  document: {
    id: string
    title: string
    type: string
    category?: string
    tags: string[]
  }
}

const DOCUMENT_TYPES = [
  { label: '通用知识', value: 'knowledge' },
  { label: 'FAQ', value: 'faq' },
  { label: '产品资料', value: 'product' },
  { label: '政策/售后', value: 'policy' },
]

const STATUS_OPTIONS = [
  { label: '已发布', value: 'active' },
  { label: '草稿', value: 'draft' },
  { label: '已归档', value: 'archived' },
]

const LANGUAGE_OPTIONS = [
  { label: '中文', value: 'zh' },
  { label: 'English', value: 'en' },
  { label: 'Português', value: 'pt' },
  { label: 'Español', value: 'es' },
  { label: 'Français', value: 'fr' },
  { label: 'Deutsch', value: 'de' },
  { label: '日本語', value: 'ja' },
  { label: '한국어', value: 'ko' },
  { label: 'العربية', value: 'ar' },
  { label: 'Русский', value: 'ru' },
  { label: '自动检测', value: 'auto' },
]

export default function KnowledgePage() {
  const [activeTab, setActiveTab] = useState('documents')
  const [items, setItems] = useState<Document[]>([])
  const [loading, setLoading] = useState(false)
  const [total, setTotal] = useState(0)
  const [searchText, setSearchText] = useState('')
  const [filterType, setFilterType] = useState<string | undefined>(undefined)
  const [filterStatus, setFilterStatus] = useState<string | undefined>(undefined)
  const [filterLanguage, setFilterLanguage] = useState<string | undefined>(undefined)

  const [modalVisible, setModalVisible] = useState(false)
  const [editingItem, setEditingItem] = useState<Document | null>(null)
  const [form] = Form.useForm()

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<SearchResult[]>([])
  const [searching, setSearching] = useState(false)

  const [askQuery, setAskQuery] = useState('')
  const [askAnswer, setAskAnswer] = useState('')
  const [askSources, setAskSources] = useState<SearchResult[]>([])
  const [asking, setAsking] = useState(false)

  const [evalQueries, setEvalQueries] = useState<string>('')
  const [evalReport, setEvalReport] = useState<any>(null)
  const [evaluating, setEvaluating] = useState(false)
  const kValues = [1, 3, 5, 10]

  const evalChartData = useMemo(() => {
    if (!evalReport?.summary) return []
    return kValues.flatMap((k) => [
      { k: `K=${k}`, type: '召回率', value: Number((evalReport.summary.recallAtK[k] * 100).toFixed(1)) },
      { k: `K=${k}`, type: '精确率', value: Number((evalReport.summary.precisionAtK[k] * 100).toFixed(1)) },
      { k: `K=${k}`, type: '命中率', value: Number((evalReport.summary.hitRateAtK[k] * 100).toFixed(1)) },
    ])
  }, [evalReport])

  const evalChartConfig = useMemo(
    () => ({
      data: evalChartData,
      xField: 'k',
      yField: 'value',
      seriesField: 'type',
      color: ['#1890ff', '#52c41a', '#faad14'],
      yAxis: {
        max: 100,
        label: { formatter: (v: any) => `${v}%` },
      },
      tooltip: {
        title: 'k',
      },
      legend: {
        position: 'top-right',
      },
      animation: false,
      height: 300,
    }),
    [evalChartData]
  )

  const [uniqueValues, setUniqueValues] = useState<{ types: string[]; categories: string[]; tags: string[] }>({
    types: [],
    categories: [],
    tags: [],
  })

  const [importText, setImportText] = useState('')
  const [importVisible, setImportVisible] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importType, setImportType] = useState<string>('knowledge')
  const [importCategory, setImportCategory] = useState<string>('')
  const [importTags, setImportTags] = useState<string[]>([])

  const loadDocuments = async () => {
    setLoading(true)
    try {
      const response = await api.get('/knowledge-base/documents', {
        params: {
          search: searchText || undefined,
          type: filterType,
          status: filterStatus,
          language: filterLanguage,
          take: 50,
        },
      })
      setItems(response.items || [])
      setTotal(response.total || 0)
    } catch (error) {
      message.error('加载失败')
    } finally {
      setLoading(false)
    }
  }

  const loadUniqueValues = async () => {
    try {
      const response = await api.get('/knowledge-base/meta/unique-values')
      setUniqueValues(response || { types: [], categories: [], tags: [] })
    } catch (error) {
      // ignore optional metadata
    }
  }

  useEffect(() => {
    loadDocuments()
    loadUniqueValues()
  }, [searchText, filterType, filterStatus, filterLanguage])

  const handleEdit = (item: Document) => {
    setEditingItem(item)
    form.setFieldsValue({
      title: item.title,
      content: item.content,
      type: item.type,
      category: item.category,
      tags: item.tags || [],
      sourceUrl: item.sourceUrl,
      status: item.status,
      language: item.language,
      chunkSize: item.chunkSize,
      chunkOverlap: item.chunkOverlap,
    })
    setModalVisible(true)
  }

  const handleDelete = async (id: string) => {
    Modal.confirm({
      title: '确认删除',
      content: '删除会同时清除其向量分块，确定继续？',
      onOk: async () => {
        try {
          await api.delete(`/knowledge-base/documents/${id}`)
          message.success('删除成功')
          loadDocuments()
        } catch (error) {
          message.error('删除失败')
        }
      },
    })
  }

  const handleReindex = async (id: string) => {
    try {
      await api.post(`/knowledge-base/documents/${id}/reindex`)
      message.success('重新索引成功')
      loadDocuments()
    } catch (error) {
      message.error('重新索引失败')
    }
  }

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      const tagValue = values.tags || []
      const tags = Array.isArray(tagValue)
        ? tagValue.map((t: string) => t.trim()).filter(Boolean)
        : tagValue.split(',').map((t: string) => t.trim()).filter(Boolean)
      const data = { ...values, tags }

      if (editingItem) {
        await api.put(`/knowledge-base/documents/${editingItem.id}`, data)
        message.success('更新成功')
      } else {
        await api.post('/knowledge-base/documents', data)
        message.success('创建成功')
      }

      setModalVisible(false)
      form.resetFields()
      setEditingItem(null)
      loadDocuments()
      loadUniqueValues()
    } catch (error) {
      message.error('操作失败')
    }
  }

  const handleSearch = async () => {
    if (!searchQuery.trim()) return
    setSearching(true)
    try {
      const response = await api.post('/knowledge-base/search', {
        query: searchQuery,
        limit: 10,
        minScore: 0.05,
      })
      setSearchResults(response.results || [])
    } catch (error) {
      message.error('搜索失败')
    } finally {
      setSearching(false)
    }
  }

  const handleAsk = async () => {
    if (!askQuery.trim()) return
    setAsking(true)
    try {
      const response = await api.post('/knowledge-base/ask', { query: askQuery })
      setAskAnswer(response.answer || '')
      setAskSources(response.sources || [])
    } catch (error) {
      message.error('问答失败')
    } finally {
      setAsking(false)
    }
  }

  const handleEvaluate = async (mode: 'manual' | 'auto') => {
    try {
      setEvaluating(true)
      let queries: { query: string; expectedDocumentTitles?: string[] }[] = []
      if (mode === 'manual' && evalQueries.trim()) {
        queries = evalQueries
          .split('\n')
          .filter((line) => line.trim())
          .map((line) => {
            const parts = line.split(/,|，/)
            const query = parts[0].trim()
            const expected = parts.slice(1).map((p) => p.trim()).filter(Boolean)
            return { query, expectedDocumentTitles: expected.length > 0 ? expected : undefined }
          })
      }
      const response = await api.post('/knowledge-base/evaluate', {
        mode,
        queries,
        k: kValues,
      })
      setEvalReport(response)
      message.success(`评测完成：${response.summary.queryCount} 条查询`)
    } catch (error) {
      message.error('评测失败')
    } finally {
      setEvaluating(false)
    }
  }

  const handleImport = async () => {
    try {
      if (importFile) {
        const formData = new FormData()
        formData.append('file', importFile)
        formData.append('type', importType)
        if (importCategory) formData.append('category', importCategory)
        if (importTags.length > 0) formData.append('tags', importTags.join(','))
        const response = await api.post('/knowledge-base/import/file', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        message.success(`上传导入 ${response.count} 篇文档`)
      } else if (importText.trim()) {
        const response = await api.post('/knowledge-base/import', {
          content: importText,
          type: importType,
          category: importCategory || undefined,
          tags: importTags.join(','),
        })
        message.success(`粘贴导入 ${response.count} 篇文档`)
      } else {
        return
      }
      setImportVisible(false)
      setImportText('')
      setImportFile(null)
      setImportType('knowledge')
      setImportCategory('')
      setImportTags([])
      loadDocuments()
      loadUniqueValues()
    } catch (error) {
      message.error('导入失败')
    }
  }

  const columns: ColumnsType<Document> = [
    {
      title: '标题',
      dataIndex: 'title',
      key: 'title',
      width: 250,
      ellipsis: true,
    },
    {
      title: '类型',
      dataIndex: 'type',
      key: 'type',
      width: 120,
      render: (type: string) => {
        const found = DOCUMENT_TYPES.find((d) => d.value === type)
        return <Tag>{found?.label || type}</Tag>
      },
    },
    {
      title: '分类',
      dataIndex: 'category',
      key: 'category',
      width: 120,
    },
    {
      title: '标签',
      dataIndex: 'tags',
      key: 'tags',
      width: 180,
      render: (tags: string[]) => (
        <Space size={[0, 8]} wrap>
          {tags?.map((tag) => (
            <Tag key={tag} color="blue">
              {tag}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '语言',
      dataIndex: 'language',
      key: 'language',
      width: 100,
      render: (lang: string) => LANGUAGE_OPTIONS.find((l) => l.value === lang)?.label || lang || '自动检测',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: string) => (
        <Badge
          status={status === 'active' ? 'success' : status === 'draft' ? 'processing' : 'default'}
          text={STATUS_OPTIONS.find((s) => s.value === status)?.label || status}
        />
      ),
    },
    {
      title: '索引时间',
      dataIndex: 'lastIndexedAt',
      key: 'lastIndexedAt',
      width: 180,
      render: (date: string) => (date ? formatLocalTime(date) : '未索引'),
    },
    {
      title: '操作',
      key: 'action',
      width: 180,
      fixed: 'right',
      render: (_, record) => (
        <Space>
          <Button type="link" icon={<ReloadOutlined />} onClick={() => handleReindex(record.id)}>
            重索引
          </Button>
          <Button type="link" icon={<EditOutlined />} onClick={() => handleEdit(record)}>
            编辑
          </Button>
          <Button type="link" danger icon={<DeleteOutlined />} onClick={() => handleDelete(record.id)}>
            删除
          </Button>
        </Space>
      ),
    },
  ]

  const renderDocumentList = () => (
    <>
      <Space style={{ marginBottom: 16 }} wrap>
        <Input
          placeholder="搜索标题/内容"
          prefix={<SearchOutlined />}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onPressEnter={loadDocuments}
          style={{ width: 250 }}
        />
        <Select
          placeholder="类型"
          allowClear
          value={filterType}
          onChange={setFilterType}
          options={[
            ...DOCUMENT_TYPES,
            ...uniqueValues.types
              .filter((t) => !DOCUMENT_TYPES.find((d) => d.value === t))
              .map((t) => ({ label: t, value: t })),
          ]}
          style={{ width: 140 }}
        />
        <Select
          placeholder="状态"
          allowClear
          value={filterStatus}
          onChange={setFilterStatus}
          options={STATUS_OPTIONS}
          style={{ width: 120 }}
        />
        <Select
          placeholder="语言"
          allowClear
          value={filterLanguage}
          onChange={setFilterLanguage}
          options={LANGUAGE_OPTIONS.filter((l) => l.value !== 'auto')}
          style={{ width: 120 }}
        />
        <Button type="primary" onClick={loadDocuments}>
          搜索
        </Button>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditingItem(null)
            form.resetFields()
            form.setFieldsValue({ type: 'knowledge', status: 'active', language: 'auto', chunkSize: 1000, chunkOverlap: 200 })
            setModalVisible(true)
          }}
        >
          新增文档
        </Button>
        <Button icon={<ImportOutlined />} onClick={() => setImportVisible(true)}>
          批量导入
        </Button>
      </Space>

      <Table
        columns={columns}
        dataSource={items}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 20, total }}
        scroll={{ x: 1300 }}
      />
    </>
  )

  const renderSearch = () => (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Space>
        <Input
          placeholder="输入问题或关键词"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onPressEnter={handleSearch}
          style={{ width: 400 }}
        />
        <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch} loading={searching}>
          语义检索
        </Button>
      </Space>
      <List
        loading={searching}
        dataSource={searchResults}
        renderItem={(item) => (
          <List.Item>
            <List.Item.Meta
              title={
                <Space>
                  <Text strong>{item.document.title}</Text>
                  <Tag>{item.document.type}</Tag>
                  <Text type="secondary">相似度 {(item.score * 100).toFixed(1)}%</Text>
                </Space>
              }
              description={
                <>
                  <Text type="secondary">分类：{item.document.category || '无'}</Text>
                  <div style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>{item.content}</div>
                </>
              }
            />
          </List.Item>
        )}
      />
    </Space>
  )

  const renderAsk = () => (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Space>
        <Input.TextArea
          placeholder="向知识库提问"
          value={askQuery}
          onChange={(e) => setAskQuery(e.target.value)}
          rows={3}
          style={{ width: 500 }}
        />
        <Button type="primary" icon={<RobotOutlined />} onClick={handleAsk} loading={asking}>
          智能问答
        </Button>
      </Space>
      {askAnswer && (
        <Card title="回答" style={{ marginTop: 16 }}>
          <div style={{ whiteSpace: 'pre-wrap' }}>{askAnswer}</div>
        </Card>
      )}
      {askSources.length > 0 && (
        <Card title="来源" style={{ marginTop: 16 }}>
          <List
            dataSource={askSources}
            renderItem={(item) => (
              <List.Item>
                <List.Item.Meta
                  title={item.document.title}
                  description={<div style={{ whiteSpace: 'pre-wrap' }}>{item.content}</div>}
                />
              </List.Item>
            )}
          />
        </Card>
      )}
    </Space>
  )

  const renderEval = () => {
    const resultColumns: ColumnsType<any> = [
      { title: '查询', dataIndex: 'query', key: 'query', ellipsis: true },
      { title: '延迟(ms)', dataIndex: 'latencyMs', key: 'latencyMs' },
      { title: '命中K', dataIndex: 'ranks', key: 'ranks', render: (ranks: number[]) => ranks.slice(0, 3).join(', ') || '-' },
      { title: 'MRR', dataIndex: 'mrr', key: 'mrr', render: (v: number) => v.toFixed(3) },
    ]

    return (
      <Space direction="vertical" style={{ width: '100%' }}>
        <Space wrap>
          <TextArea
            rows={5}
            style={{ width: 500 }}
            value={evalQueries}
            onChange={(e) => setEvalQueries(e.target.value)}
            placeholder={`每行一条评测，格式：查询,期望文档标题1,期望文档标题2...\n例如：\n退换货政策,退换货政策\n发货多久,Shipping Policy`}
          />
          <Space direction="vertical">
            <Button type="primary" icon={<RobotOutlined />} onClick={() => handleEvaluate('manual')} loading={evaluating} disabled={!evalQueries.trim()}>
              运行手动评测
            </Button>
            <Button icon={<RobotOutlined />} onClick={() => handleEvaluate('auto')} loading={evaluating}>
              自动生成并评测
            </Button>
          </Space>
        </Space>

        {evalReport?.summary && (
          <>
            <Row gutter={16} style={{ marginTop: 16 }}>
              <Col span={6}>
                <Card><Statistic title={<Tooltip title="本次评估包含的查询总数">查询数</Tooltip>} value={evalReport.summary.queryCount} /></Card>
              </Col>
              <Col span={6}>
                <Card><Statistic title={<Tooltip title="单次检索端到端平均耗时（含向量化、检索、融合）">平均延迟(ms)</Tooltip>} value={evalReport.summary.avgLatencyMs.toFixed(1)} /></Card>
              </Col>
              <Col span={6}>
                <Card><Statistic title={<Tooltip title="Mean Reciprocal Rank：首个命中结果倒数排名的平均值，越接近 1 越好">MRR</Tooltip>} value={evalReport.summary.mrr.toFixed(3)} /></Card>
              </Col>
              <Col span={6}>
                <Card><Statistic title={<Tooltip title="前 5 个结果中至少命中 1 个期望文档的查询比例">Hit@5</Tooltip>} value={`${(evalReport.summary.hitRateAtK[5] * 100).toFixed(1)}%`} /></Card>
              </Col>
            </Row>

            <Card title="指标对比" style={{ marginTop: 16 }}>
              <Column {...evalChartConfig} />
            </Card>

            <Card title="逐条结果" style={{ marginTop: 16 }}>
              <Table columns={resultColumns} dataSource={evalReport.results} rowKey="query" pagination={{ pageSize: 10 }} />
            </Card>
          </>
        )}
      </Space>
    )
  }

  return (
    <Card>
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          { key: 'documents', label: '文档管理', children: renderDocumentList() },
          { key: 'search', label: '语义检索', children: renderSearch() },
          { key: 'ask', label: '知识库问答', children: renderAsk() },
          { key: 'eval', label: '性能评估', children: renderEval() },
        ]}
      />

      <Modal
        title={editingItem ? '编辑文档' : '新增文档'}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => {
          setModalVisible(false)
          form.resetFields()
          setEditingItem(null)
        }}
        width={800}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="title"
            label="标题"
            rules={[{ required: true, message: '请输入标题' }]}
          >
            <Input placeholder="例如：退换货政策" />
          </Form.Item>
          <Form.Item
            name="content"
            label="正文"
            rules={[{ required: true, message: '请输入正文' }]}
          >
            <TextArea rows={10} placeholder="支持 Markdown、纯文本，保存后自动分块并向量化" />
          </Form.Item>
          <Space wrap style={{ width: '100%' }}>
            <Form.Item name="type" label="类型" style={{ width: 160 }}>
              <AutoComplete
                options={[
                  ...DOCUMENT_TYPES,
                  ...uniqueValues.types
                    .filter((t) => !DOCUMENT_TYPES.find((d) => d.value === t))
                    .map((t) => ({ label: t, value: t })),
                ]}
                placeholder="选择或输入类型"
                allowClear
              />
            </Form.Item>
            <Form.Item name="status" label="状态" style={{ width: 140 }}>
              <Select options={STATUS_OPTIONS} />
            </Form.Item>
            <Form.Item name="language" label="语言" style={{ width: 160 }}>
              <Select options={LANGUAGE_OPTIONS} />
            </Form.Item>
            <Form.Item name="category" label="分类" style={{ width: 200 }}>
              <AutoComplete
                options={uniqueValues.categories.map((c) => ({ label: c, value: c }))}
                placeholder="例如：售后"
                allowClear
              />
            </Form.Item>
          </Space>
          <Form.Item name="tags" label="标签">
            <Select
              mode="tags"
              options={uniqueValues.tags.map((t) => ({ label: t, value: t }))}
              placeholder="输入后回车，可复用已有标签"
            />
          </Form.Item>
          <Form.Item name="sourceUrl" label="来源链接">
            <Input placeholder="https://..." />
          </Form.Item>
          <Space wrap>
            <Form.Item name="chunkSize" label="分块大小" style={{ width: 140 }}>
              <InputNumber min={100} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="chunkOverlap" label="重叠大小" style={{ width: 140 }}>
              <InputNumber min={0} style={{ width: '100%' }} />
            </Form.Item>
          </Space>
        </Form>
      </Modal>

      <Modal
        title="批量导入"
        open={importVisible}
        onOk={handleImport}
        onCancel={() => {
          setImportVisible(false)
          setImportText('')
          setImportFile(null)
          setImportType('knowledge')
          setImportCategory('')
          setImportTags([])
        }}
        width={700}
      >
        <p>支持粘贴 Markdown/纯文本，或上传 .txt / .md / .csv / .pdf / .docx 文件。CSV 支持 title/content/type/category/tags/language 等列。</p>
        <Space direction="vertical" style={{ width: '100%', marginBottom: 16 }}>
          <Space wrap>
            <AutoComplete
              style={{ width: 160 }}
              value={importType}
              onChange={setImportType}
              options={[
                ...DOCUMENT_TYPES,
                ...uniqueValues.types
                  .filter((t) => !DOCUMENT_TYPES.find((d) => d.value === t))
                  .map((t) => ({ label: t, value: t })),
              ]}
              placeholder="类型（可选）"
            />
            <AutoComplete
              style={{ width: 160 }}
              value={importCategory}
              onChange={setImportCategory}
              options={uniqueValues.categories.map((c) => ({ label: c, value: c }))}
              placeholder="分类（可选）"
            />
            <Select
              mode="tags"
              style={{ width: 240 }}
              value={importTags}
              onChange={setImportTags}
              options={uniqueValues.tags.map((t) => ({ label: t, value: t }))}
              placeholder="标签（可选）"
            />
          </Space>
          <input
            type="file"
            accept=".txt,.md,.markdown,.csv,.pdf,.docx,.doc"
            onChange={(e) => setImportFile(e.target.files?.[0] || null)}
          />
        </Space>
        <TextArea
          rows={12}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder={`以 "## " 开头的章节会被拆分为独立文档。例如：\n\n## 退换货政策\n内容...\n\n## 发货说明\n内容...\n\nCSV 示例：title,content,type,category,tags\n退换货政策,7天无理由...,policy,售后,退货 退款`}
        />
      </Modal>
    </Card>
  )
}
