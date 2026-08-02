import { useState, useEffect } from 'react'
import { Card, Form, Input, InputNumber, Button, message, Tabs, Divider, Switch, Typography, Select, Table, Modal, Space, Tag, Alert } from 'antd'
import { SaveOutlined, PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons'
import api from '../utils/api'
import MetaAdsSettings from '../components/MetaAdsSettings'
import CronLogs from '../components/CronLogs'
import SystemConfigSettings from '../components/SystemConfigSettings'
import BackupSettings from '../components/BackupSettings'
import CronSettings from '../components/CronSettings'

const AI_PURPOSES = ['chat', 'voice', 'image', 'embedding'] as const
type AiPurpose = (typeof AI_PURPOSES)[number]

const purposeLabels: Record<AiPurpose, string> = {
  chat: '业务回复',
  voice: '语音识别',
  image: '图像识别',
  embedding: 'Embedding 向量模型',
}

const purposeModelTips: Record<AiPurpose, string> = {
  chat: '例如：gpt-4o, gpt-4o-mini',
  voice: '例如：whisper-1（仅用于语音识别）',
  image: '例如：gpt-4o（多模态视觉模型）',
  embedding: '例如：text-embedding-3-small（用于知识库 RAG 向量化）',
}

interface TagDef {
  id: string
  name: string
  color?: string | null
  createdAt?: string
}

function TagManagement() {
  const [tags, setTags] = useState<TagDef[]>([])
  const [tagLoading, setTagLoading] = useState(false)
  const [modalVisible, setModalVisible] = useState(false)
  const [editingTag, setEditingTag] = useState<TagDef | null>(null)
  const [tagForm] = Form.useForm()

  const loadTags = async () => {
    setTagLoading(true)
    try {
      const res = await api.get('/tags')
      setTags(res.data.tags || [])
    } catch {
      message.error('加载标签失败')
    } finally {
      setTagLoading(false)
    }
  }

  useEffect(() => {
    loadTags()
  }, [])

  const openCreate = () => {
    setEditingTag(null)
    tagForm.resetFields()
    setModalVisible(true)
  }

  const openEdit = (tag: TagDef) => {
    setEditingTag(tag)
    tagForm.setFieldsValue({ name: tag.name, color: tag.color || '' })
    setModalVisible(true)
  }

  const handleSubmit = async () => {
    try {
      const values = await tagForm.validateFields()
      const color = typeof values.color === 'object' ? values.color?.toHexString?.() : values.color
      if (editingTag) {
        await api.put(`/tags/${editingTag.id}`, { name: values.name, color })
        message.success('标签已更新')
      } else {
        await api.post('/tags', { id: values.id, name: values.name, color })
        message.success('标签已创建')
      }
      setModalVisible(false)
      loadTags()
    } catch {
      message.error('操作失败')
    }
  }

  const handleDelete = (id: string) => {
    Modal.confirm({
      title: '确认删除标签',
      content: '删除后无法恢复，且不会自动从客户档案中移除该标签，确定继续？',
      onOk: async () => {
        try {
          await api.delete(`/tags/${id}`)
          message.success('标签已删除')
          loadTags()
        } catch {
          message.error('删除失败')
        }
      },
    })
  }

  const columns = [
    { title: '标签 ID', dataIndex: 'id', key: 'id', width: 200 },
    {
      title: '显示名称',
      dataIndex: 'name',
      key: 'name',
      render: (name: string, record: TagDef) => (
        <Tag color={record.color || undefined}>{name}</Tag>
      ),
    },
    { title: '颜色', dataIndex: 'color', key: 'color', width: 100, render: (c: string) => c || '—' },
    {
      title: '操作',
      key: 'action',
      width: 120,
      render: (_: any, record: TagDef) => (
        <Space>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(record)}>编辑</Button>
          <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={() => handleDelete(record.id)}>删除</Button>
        </Space>
      ),
    },
  ]

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新增标签</Button>
      </div>
      <Table
        dataSource={tags}
        columns={columns}
        rowKey="id"
        loading={tagLoading}
        pagination={{ pageSize: 20 }}
        size="small"
      />
      <Modal
        title={editingTag ? '编辑标签' : '新增标签'}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => setModalVisible(false)}
        destroyOnClose
      >
        <Form form={tagForm} layout="vertical">
          {!editingTag && (
            <Form.Item name="id" label="标签 ID（ASCII，不可修改）" rules={[{ required: true }]}>
              <Input placeholder="如：hot_lead, sku:abc" />
            </Form.Item>
          )}
          <Form.Item name="name" label="显示名称" rules={[{ required: true }]}>
            <Input placeholder="如：高意向客户" />
          </Form.Item>
          <Form.Item name="color" label="颜色（Ant Design 色值，如 red / #f00）">
            <Input placeholder="blue / gold / red / #1677ff" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default function SettingsPage() {
  const [chatForm] = Form.useForm()
  const [voiceForm] = Form.useForm()
  const [imageForm] = Form.useForm()
  const [embeddingForm] = Form.useForm()
  const aiForms: Record<AiPurpose, typeof chatForm> = {
    chat: chatForm,
    voice: voiceForm,
    image: imageForm,
    embedding: embeddingForm,
  }

  const [integrationForm] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [webhookUrl, setWebhookUrl] = useState('')
  const [aiHasKey, setAiHasKey] = useState<Record<AiPurpose, boolean>>({
    chat: false,
    voice: false,
    image: false,
    embedding: false,
  })

  // 加载配置
  const loadConfig = async () => {
    setLoading(true)
    try {
      const response = await api.get('/settings/config')

      if (response.aiConfigs) {
        const nextHasKey = { ...aiHasKey }
        for (const purpose of AI_PURPOSES) {
          const cfg = response.aiConfigs[purpose]
          if (cfg) {
            nextHasKey[purpose] = !!cfg.hasApiKey
            aiForms[purpose].setFieldsValue({
              provider: cfg.provider || 'openai',
              apiKey: '',
              apiUrl: cfg.apiUrl || '',
              modelName: cfg.modelName || '',
              audioModel: cfg.audioModel || '',
              imageModel: cfg.imageModel || '',
              confidenceThreshold: cfg.confidenceThreshold,
              waitForCustomerMaxSeconds: cfg.waitForCustomerMaxSeconds ?? 10,
              maxPerToolCalls: cfg.maxPerToolCalls ?? 3,
              maxCreateOrderRetries: cfg.maxCreateOrderRetries ?? 2,
              agentMode: cfg.agentMode || 'unified',
              temperature: cfg.temperature ?? 0.7,
              maxTokens: cfg.maxTokens ?? 1000,
              userPrompt: cfg.userPrompt || '',
            })
          }
        }
        setAiHasKey(nextHasKey)
      }

      if (response.integrationConfig) {
        integrationForm.setFieldsValue({
          whatsappAccessToken: response.integrationConfig.whatsappAccessToken,
          whatsappPhoneNumberId: response.integrationConfig.whatsappPhoneNumberId,
          whatsappVerifyToken: response.integrationConfig.whatsappVerifyToken,
          metaAppId: response.integrationConfig.metaAppId,
          metaAppSecret: response.integrationConfig.metaAppSecret,
          testMode: response.integrationConfig.testMode,
          externalOrderBaseUrl: response.integrationConfig.externalOrderBaseUrl || '',
          externalOrderAuthType: response.integrationConfig.externalOrderAuthType || 'bearer',
          externalOrderAuthValue: '',
          externalOrderCallbackSecret: '',
        })
      }
      setWebhookUrl(response.integrationConfig?.webhookUrl || '')
    } catch (error) {
      message.error('加载配置失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadConfig()
  }, [])

  // 保存某个用途的 AI 配置
  const handleSaveAI = async (purpose: AiPurpose) => {
    try {
      const values = await aiForms[purpose].validateFields()
      setSaving(true)
      await api.put('/settings/ai-config', { purpose, ...values })
      message.success(`${purposeLabels[purpose]} 配置保存成功`)
      setAiHasKey((prev) => ({ ...prev, [purpose]: true }))
    } catch (error) {
      message.error('保存失败')
    } finally {
      setSaving(false)
    }
  }

  // 保存集成配置
  const handleSaveIntegration = async () => {
    try {
      const values = await integrationForm.validateFields()
      setSaving(true)
      await api.put('/settings/integration-config', values)
      message.success('集成配置保存成功')
    } catch (error) {
      message.error('保存失败')
    } finally {
      setSaving(false)
    }
  }

  const renderAiForm = (purpose: AiPurpose) => {
    const showAudioModel = purpose === 'voice'
    const showImageModel = purpose === 'image'
    const showWait = purpose === 'chat'
    const showAgentMode = purpose === 'chat'
    const showAdvanced = purpose !== 'embedding'

    return (
      <Form form={aiForms[purpose]} layout="vertical" style={{ maxWidth: 600 }}>
        <Form.Item name="provider" label="Provider" initialValue="openai">
          <Select
            options={[
              { value: 'openai', label: 'OpenAI' },
              { value: 'custom', label: '自定义 OpenAI-compatible 端点' },
            ]}
          />
        </Form.Item>

        <Form.Item
          name="apiKey"
          label="API Key"
          rules={[{ required: !aiHasKey[purpose], message: '请输入 API Key' }]}
        >
          <Input.Password
            placeholder={aiHasKey[purpose] ? '已设置，留空保持不变' : 'sk-...'}
          />
        </Form.Item>

        <Form.Item
          name="apiUrl"
          label="自定义端点（可选）"
          tooltip="留空使用官方端点，或填入兼容 OpenAI 的第三方端点"
        >
          <Input placeholder="https://api.openai.com/v1" />
        </Form.Item>

        <Form.Item
          name="modelName"
          label="模型名称"
          rules={[{ required: true, message: '请输入模型名称' }]}
          tooltip={purposeModelTips[purpose]}
        >
          <Input placeholder={purposeModelTips[purpose]} />
        </Form.Item>

        {showAudioModel && (
          <Form.Item
            name="audioModel"
            label="语音模型"
            tooltip="Whisper 模型名称，例如 whisper-1"
          >
            <Input placeholder="whisper-1" />
          </Form.Item>
        )}

        {showImageModel && (
          <Form.Item
            name="imageModel"
            label="图像模型"
            tooltip="多模态视觉模型名称，例如 gpt-4o"
          >
            <Input placeholder="gpt-4o" />
          </Form.Item>
        )}

        {showAdvanced && (
          <Form.Item
            name="confidenceThreshold"
            label="置信度阈值"
            rules={[{ required: true, message: '请输入置信度阈值' }]}
            tooltip="低于此值时自动转接人工，范围 0.0-1.0"
          >
            <InputNumber
              min={0}
              max={1}
              step={0.05}
              precision={2}
              style={{ width: '100%' }}
            />
          </Form.Item>
        )}

        {showWait && (
          <Form.Item
            name="waitForCustomerMaxSeconds"
            label="等客户回复最长秒数"
            rules={[{ required: true, message: '请输入最长等待秒数' }]}
            tooltip="调用 wait_for_customer 后，超过此秒数未收到客户下一条消息视为等待结束；下次消息会重新生成回复而不是继续等待。"
          >
            <InputNumber min={1} max={60} step={1} style={{ width: '100%' }} />
          </Form.Item>
        )}

        {showAgentMode && (
          <Form.Item
            name="agentMode"
            label="多模态处理模式"
            tooltip="统一：由业务模型一次性识别语音/图片并生成回复，性价比高；分开：用独立语音/图像模型识别后再由业务模型回复，准确率更高但更贵。"
          >
            <Select options={[
              { label: '统一（一个 Agent）', value: 'unified' },
              { label: '分开（独立识别 + 业务回复）', value: 'separate' },
            ]} />
          </Form.Item>
        )}

        {showAdvanced && (
          <>
            <Form.Item name="temperature" label="Temperature" tooltip="采样温度，范围 0.0-2.0">
              <InputNumber
                min={0}
                max={2}
                step={0.1}
                precision={2}
                style={{ width: '100%' }}
              />
            </Form.Item>

            <Form.Item name="maxTokens" label="Max Tokens" tooltip="单次回复最大 token 数">
              <InputNumber min={1} step={100} style={{ width: '100%' }} />
            </Form.Item>

            <Form.Item
              name="maxPerToolCalls"
              label="同类工具最大连续调用次数"
              rules={[{ required: true, message: '请输入最大调用次数' }]}
              tooltip="单轮对话中同一个工具最多连续调用次数，超过则返回错误提示给模型"
            >
              <InputNumber min={1} max={20} step={1} style={{ width: '100%' }} />
            </Form.Item>

            <Form.Item
              name="maxCreateOrderRetries"
              label="创建订单缺失信息最大重试次数"
              rules={[{ required: true, message: '请输入重试次数' }]}
              tooltip="create_order 因缺信息失败后，最多反问客户几次补全，超过则转人工"
            >
              <InputNumber min={0} max={10} step={1} style={{ width: '100%' }} />
            </Form.Item>

            <Form.Item
              name="userPrompt"
              label="自定义提示词"
              tooltip="追加在系统提示词之后，可设定语气、风格、额外规则等"
            >
              <Input.TextArea
                rows={4}
                placeholder="例如：语气亲切活泼，优先推荐库存充足的商品，遇到价格问题请转人工。"
              />
            </Form.Item>
          </>
        )}

        <Form.Item>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            onClick={() => handleSaveAI(purpose)}
            loading={saving}
          >
            保存 {purposeLabels[purpose]} 配置
          </Button>
        </Form.Item>
      </Form>
    )
  }

  return (
    <Card loading={loading}>
      <Tabs
        items={[
          {
            key: 'ai',
            label: 'AI 配置',
            children: (
              <Tabs
                defaultActiveKey="chat"
                items={[
                  {
                    key: 'chat',
                    label: '业务回复',
                    children: renderAiForm('chat'),
                  },
                  {
                    key: 'voice',
                    label: '语音识别',
                    children: renderAiForm('voice'),
                  },
                  {
                    key: 'image',
                    label: '图像识别',
                    children: renderAiForm('image'),
                  },
                  {
                    key: 'embedding',
                    label: 'Embedding 模型',
                    children: renderAiForm('embedding'),
                  },
                ]}
              />
            ),
          },
          {
            key: 'meta',
            label: 'Meta 广告',
            children: <MetaAdsSettings />,
          },
          {
            key: 'logs',
            label: '任务日志',
            children: <CronLogs />,
          },
          {
            key: 'system',
            label: '系统环境变量',
            children: <SystemConfigSettings />,
          },
          {
            key: 'cron',
            label: '定时任务',
            children: <CronSettings />,
          },
          {
            key: 'backup',
            label: '备份与导出',
            children: <BackupSettings />,
          },
          {
            key: 'tags',
            label: '标签管理',
            children: <TagManagement />,
          },
          {
            key: 'integration',
            label: '集成配置',
            children: (
              <Form form={integrationForm} layout="vertical" style={{ maxWidth: 600 }}>
                <Divider orientation="left">WhatsApp 配置</Divider>

                {webhookUrl && (
                  <Form.Item label="Webhook URL">
                    <Typography.Text copyable>{webhookUrl}</Typography.Text>
                  </Form.Item>
                )}

                <Form.Item
                  name="whatsappAccessToken"
                  label="Access Token"
                  rules={[{ required: true, message: '请输入 WhatsApp Access Token' }]}
                >
                  <Input.Password placeholder="EAAxxxxxxxx..." />
                </Form.Item>

                <Form.Item
                  name="whatsappPhoneNumberId"
                  label="Phone Number ID"
                  rules={[{ required: true, message: '请输入 Phone Number ID' }]}
                >
                  <Input placeholder="123456789012345" />
                </Form.Item>

                <Form.Item
                  name="whatsappVerifyToken"
                  label="Verify Token"
                  rules={[{ required: true, message: '请输入 Verify Token' }]}
                  tooltip="用于 Webhook 验证"
                >
                  <Input placeholder="your_verify_token" />
                </Form.Item>

                <Divider orientation="left">Meta 广告配置</Divider>

                <Form.Item
                  name="metaAppId"
                  label="App ID"
                >
                  <Input placeholder="Meta App ID" />
                </Form.Item>

                <Form.Item
                  name="metaAppSecret"
                  label="App Secret"
                >
                  <Input.Password placeholder="Meta App Secret" />
                </Form.Item>

                <Form.Item
                  name="testMode"
                  label="TEST 模式"
                  valuePropName="checked"
                  tooltip="开启后 AI 只生成回复，不会真正发送 WhatsApp 消息，用于测试回复质量"
                >
                  <Switch checkedChildren="开" unCheckedChildren="关" />
                </Form.Item>

                <Divider orientation="left">外部订单系统（可选）</Divider>

                <Alert
                  type="info"
                  showIcon
                  message="配置后，AI 建单将调用外部 HTTP 接口而非本地数据库；留空则继续使用本地订单系统。"
                  style={{ marginBottom: 16 }}
                />

                <Form.Item
                  name="externalOrderBaseUrl"
                  label="外部订单系统 Base URL"
                  tooltip="例如：https://erp.example.com/api"
                >
                  <Input placeholder="https://erp.example.com/api" />
                </Form.Item>

                <Form.Item
                  name="externalOrderAuthType"
                  label="鉴权方式"
                >
                  <Select
                    options={[
                      { value: 'bearer', label: 'Bearer Token' },
                      { value: 'api_key', label: 'API Key (Header)' },
                      { value: 'basic', label: 'Basic Auth' },
                    ]}
                  />
                </Form.Item>

                <Form.Item
                  name="externalOrderAuthValue"
                  label="鉴权凭证"
                  tooltip="Bearer Token、API Key 或 Base64(user:pass)；留空保持现有值不变"
                >
                  <Input.Password placeholder="留空保持不变" />
                </Form.Item>

                <Form.Item
                  name="externalOrderCallbackSecret"
                  label="回调签名密钥"
                  tooltip="外部系统推送订单状态变更回调时用于验签的密钥；留空保持不变"
                >
                  <Input.Password placeholder="留空保持不变" />
                </Form.Item>

                <Form.Item label="回调接收 URL">
                  <Typography.Text copyable>
                    {(() => {
                      try {
                        const baseUrl = webhookUrl || (typeof window !== 'undefined' ? window.location.origin : '')
                        return baseUrl.replace('/api/whatsapp/webhook', '/api/orders/callback')
                      } catch {
                        return webhookUrl
                      }
                    })()}
                  </Typography.Text>
                </Form.Item>

                <Form.Item>
                  <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    onClick={handleSaveIntegration}
                    loading={saving}
                  >
                    保存集成配置
                  </Button>
                </Form.Item>
              </Form>
            ),
          },
        ]}
      />
    </Card>
  )
}
