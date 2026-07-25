import { useState, useEffect } from 'react'
import { Card, Form, Input, InputNumber, Button, message, Tabs, Divider, Switch, Typography } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import api from '../utils/api'
import MetaAdsSettings from '../components/MetaAdsSettings'
import CronLogs from '../components/CronLogs'
import SystemConfigSettings from '../components/SystemConfigSettings'
import BackupSettings from '../components/BackupSettings'
import CronSettings from '../components/CronSettings'

export default function SettingsPage() {
  const [aiForm] = Form.useForm()
  const [integrationForm] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [webhookUrl, setWebhookUrl] = useState('')

  // 加载配置
  const loadConfig = async () => {
    setLoading(true)
    try {
      const response = await api.get('/settings/config')

      if (response.aiConfig) {
        aiForm.setFieldsValue({
          openaiApiKey: response.aiConfig.openaiApiKey,
          openaiModel: response.aiConfig.openaiModel,
          customEndpoint: response.aiConfig.customEndpoint,
          confidenceThreshold: response.aiConfig.confidenceThreshold,
          userPrompt: response.aiConfig.userPrompt || '',
        })
      }

      if (response.integrationConfig) {
        integrationForm.setFieldsValue({
          whatsappAccessToken: response.integrationConfig.whatsappAccessToken,
          whatsappPhoneNumberId: response.integrationConfig.whatsappPhoneNumberId,
          whatsappVerifyToken: response.integrationConfig.whatsappVerifyToken,
          metaAppId: response.integrationConfig.metaAppId,
          metaAppSecret: response.integrationConfig.metaAppSecret,
          testMode: response.integrationConfig.testMode,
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

  // 保存 AI 配置
  const handleSaveAI = async () => {
    try {
      const values = await aiForm.validateFields()
      setSaving(true)
      await api.put('/settings/ai-config', values)
      message.success('AI 配置保存成功')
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

  return (
    <Card loading={loading}>
      <Tabs
        items={[
          {
            key: 'ai',
            label: 'AI 配置',
            children: (
              <Form form={aiForm} layout="vertical" style={{ maxWidth: 600 }}>
                <Form.Item
                  name="openaiApiKey"
                  label="OpenAI API Key"
                  rules={[{ required: true, message: '请输入 API Key' }]}
                >
                  <Input.Password placeholder="sk-..." />
                </Form.Item>

                <Form.Item
                  name="openaiModel"
                  label="模型名称"
                  rules={[{ required: true, message: '请输入模型名称' }]}
                  tooltip="例如：gpt-4o, gpt-4o-mini"
                >
                  <Input placeholder="gpt-4o" />
                </Form.Item>

                <Form.Item
                  name="customEndpoint"
                  label="自定义端点（可选）"
                  tooltip="留空使用官方端点，或填入兼容 OpenAI 的第三方端点"
                >
                  <Input placeholder="https://api.openai.com/v1" />
                </Form.Item>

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

                <Form.Item
                  name="userPrompt"
                  label="用户自定义提示词"
                  tooltip="追加在系统提示词之后，可设定语气、风格、额外规则等"
                >
                  <Input.TextArea
                    rows={4}
                    placeholder="例如：语气亲切活泼，优先推荐库存充足的商品，遇到价格问题请转人工。"
                  />
                </Form.Item>

                <Form.Item>
                  <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    onClick={handleSaveAI}
                    loading={saving}
                  >
                    保存 AI 配置
                  </Button>
                </Form.Item>
              </Form>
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
