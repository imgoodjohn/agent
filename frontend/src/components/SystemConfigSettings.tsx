import { useState, useEffect } from 'react'
import { Form, Input, Button, Card, Alert, message, Collapse, Space, Tag } from 'antd'
import api from '../utils/api'

export default function SystemConfigSettings() {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.get('/settings/system-config')
      form.setFieldsValue(res.data.env)
    } catch {
      message.error('加载系统配置失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleSave = async (values: Record<string, string>) => {
    setSaving(true)
    try {
      await api.put('/settings/system-config', { env: values })
      message.success('系统配置已保存（部分项需要重启后生效）')
    } catch {
      message.error('保存失败')
    } finally {
      setSaving(false)
    }
  }

  const groups = [
    {
      key: 'server',
      label: '服务器',
      keys: ['NODE_ENV', 'PORT', 'FRONTEND_URL', 'CLUSTER_WORKERS'],
    },
    {
      key: 'db',
      label: '数据库',
      keys: ['DATABASE_URL', 'DATABASE_CONNECTION_LIMIT', 'DATABASE_STATEMENT_TIMEOUT'],
    },
    {
      key: 'auth',
      label: '认证',
      keys: ['JWT_SECRET', 'JWT_EXPIRES_IN', 'BCRYPT_ROUNDS'],
    },
    {
      key: 'ai',
      label: 'AI',
      keys: ['OPENAI_API_KEY', 'OPENAI_MODEL', 'OPENAI_BASE_URL', 'OPENAI_AUDIO_MODEL'],
    },
    {
      key: 'external',
      label: '外部 API / 邮件 / 存储',
      keys: [
        'EXTERNAL_API_NAME',
        'EXTERNAL_API_BASE_URL',
        'EXTERNAL_API_KEY',
        'EMAIL_PROVIDER',
        'EMAIL_FROM',
        'EMAIL_API_KEY',
        'SMTP_HOST',
        'SMTP_PORT',
        'SMTP_SECURE',
        'SMTP_USER',
        'SMTP_PASS',
        'STORAGE_TYPE',
        'S3_ENDPOINT',
        'S3_BUCKET',
        'S3_ACCESS_KEY',
        'S3_SECRET_KEY',
        'S3_REGION',
        'STORAGE_PATH',
      ],
    },
    {
      key: 'meta',
      label: 'Meta / WhatsApp',
      keys: [
        'META_ACCESS_TOKEN',
        'META_PHONE_NUMBER_ID',
        'META_WEBHOOK_VERIFY_TOKEN',
        'META_APP_SECRET',
        'META_GRAPH_API_URL',
        'WHATSAPP_API_VERSION',
        'WHATSAPP_QUEUE_CONCURRENCY',
        'WHATSAPP_MESSAGE_MERGE_WINDOW_MS',
      ],
    },
    {
      key: 'misc',
      label: '其他',
      keys: [
        'ADMIN_EMAIL',
        'RATE_LIMIT_WINDOW_MS',
        'RATE_LIMIT_MAX_REQUESTS',
        'CONFIG_ENCRYPTION_KEY',
        'DEBUG_MODE',
        'ENABLE_AUDIT_LOG',
        'WORKFLOW_ENABLED',
      ],
    },
  ]

  const secretKeys = new Set([
    'JWT_SECRET',
    'OPENAI_API_KEY',
    'EXTERNAL_API_KEY',
    'EMAIL_API_KEY',
    'SMTP_PASS',
    'S3_SECRET_KEY',
    'META_ACCESS_TOKEN',
    'META_APP_SECRET',
    'CONFIG_ENCRYPTION_KEY',
    'DATABASE_URL',
  ])

  return (
    <Card loading={loading} title="系统环境变量" extra={<Tag color="orange">部分项需重启生效</Tag>}>
      <Alert
        type="warning"
        showIcon
        message="修改后即时生效的范围取决于后端代码读取方式，端口/数据库等基础项需要重启服务。"
        style={{ marginBottom: 16 }}
      />
      <Form form={form} layout="vertical" onFinish={handleSave}>
        <Collapse defaultActiveKey={['server', 'auth', 'ai', 'meta', 'misc']}>
          {groups.map((group) => (
            <Collapse.Panel header={group.label} key={group.key}>
              <Space direction="vertical" style={{ width: '100%' }}>
                {group.keys.map((key) => (
                  <Form.Item key={key} name={key} label={key} style={{ marginBottom: 8 }}>
                    {secretKeys.has(key) ? (
                      <Input.Password placeholder="******" />
                    ) : (
                      <Input placeholder="" />
                    )}
                  </Form.Item>
                ))}
              </Space>
            </Collapse.Panel>
          ))}
        </Collapse>
        <Form.Item style={{ marginTop: 16 }}>
          <Button type="primary" htmlType="submit" loading={saving}>
            保存
          </Button>
        </Form.Item>
      </Form>
    </Card>
  )
}
